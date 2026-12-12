import { z } from "zod";
import { schemaSchema } from "@/core/schema/zod";
import { validateSchema } from "@/core/schema/validate";
import { AiConfigError, AiProviderError, getProvider } from "@/server/ai";
import { askSchema } from "@/server/ai/ask";
import { budgetedProvider } from "@/server/ai/budget";
import { assertFlag, withAiLog } from "@/server/admin/settings";
import { sessionUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, errorResponse, HttpError, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/ai/ask — "Ask the schema".
 * Body: { schema, question } → { sql, explanation }. The SQL is checked against
 * the schema (single read-only statement, known tables/columns) and is never
 * executed. Stateless: the schema comes from the editor, so no ownership check
 * is needed; requests are rate-limited per client like drafting.
 */

export const maxDuration = 60;

const perMinute = createRateLimiter({ limit: 10, windowMs: 60_000 });
const perDay = createRateLimiter({ limit: 200, windowMs: 24 * 60 * 60_000 });

const bodySchema = z.strictObject({
  schema: schemaSchema,
  question: z.string().trim().min(1, "Question is empty.").max(1000, "Question is too long (max 1000 characters)."),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const ip = clientIp(req);
    enforceRateLimit(perMinute, ip);

    const body = await readJson(req, bodySchema, 2_000_000);
    if (validateSchema(body.schema).length) throw new HttpError(400, "The current schema is invalid.");
    if (body.schema.tables.length === 0) throw new HttpError(400, "Add some tables before asking questions.");

    // Signed-in editors use the "AI in projects" switch; anonymous /try visitors the scratch-editor one.
    const db = await getDb();
    const viewer = await sessionUser(req).catch(() => null);
    await assertFlag(db, viewer ? "ai" : "demoAi");

    let configured;
    try {
      configured = getProvider();
    } catch (e) {
      if (e instanceof AiConfigError) throw new HttpError(503, e.message);
      throw e;
    }
    // Past the daily quota or the global cap, the offline drafter answers instead.
    const budgeted = await budgetedProvider({ provider: configured, perDay, key: ip, getDb });
    const { notice } = budgeted;
    const provider = withAiLog(budgeted.provider, db, { userId: viewer?.id ?? null, kind: viewer ? "draft" : "demo" });

    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(50_000)]);
    try {
      const result = await askSchema({ provider, schema: body.schema, question: body.question, signal });
      const meta = { provider: provider.name, model: provider.model, usage: result.usage, ...(notice ? { notice } : {}) };
      if (!result.ok) return json({ ok: false, error: result.error, problems: result.problems, ...meta }, { status: 422 });
      return json({ ok: true, sql: result.sql, explanation: result.explanation, ...meta });
    } catch (e) {
      if (e instanceof AiProviderError) {
        console.error(`[ai] ${provider.name} failed:`, e.message);
        throw new HttpError(
          e.status === 429 ? 429 : 502,
          e.status && e.status >= 500 ? "The AI service is busy right now. Wait a moment and try again." : "The AI provider failed to respond. Try again.",
        );
      }
      if (signal.aborted) throw new HttpError(504, "The AI took too long to respond.");
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
}
