import { z } from "zod";
import { schemaSchema } from "@/core/schema/zod";
import { validateSchema } from "@/core/schema/validate";
import { AiConfigError, AiProviderError, draftWithRetry, getProvider } from "@/server/ai";
import { budgetedProvider } from "@/server/ai/budget";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, errorResponse, HttpError, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/ai/draft — anonymous drafting for the /try editor.
 * Body: { schema, message, history? } → { reply, ops, warnings } (validated, NOT applied).
 * Project-scoped drafting (/api/projects/:id/ai/draft) reuses `draftWithRetry`.
 */

export const maxDuration = 120;

const perMinute = createRateLimiter({ limit: 10, windowMs: 60_000 });
const perDay = createRateLimiter({ limit: 200, windowMs: 24 * 60 * 60_000 });

const bodySchema = z.strictObject({
  schema: schemaSchema,
  message: z.string().trim().min(1, "Message is empty.").max(2000, "Message is too long (max 2000 characters)."),
  history: z
    .array(z.strictObject({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) }))
    .max(20)
    .default([]),
  /** Selected table: limits the draft to that table. */
  focus: z.string().trim().min(1).max(128).optional(),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const ip = clientIp(req);
    enforceRateLimit(perMinute, ip);

    const body = await readJson(req, bodySchema, 2_000_000);
    const problems = validateSchema(body.schema);
    if (problems.length)
      throw new HttpError(400, "The current schema is invalid.", problems.slice(0, 10).map((p) => p.message));
    if (body.focus && !body.schema.tables.some((t) => t.name === body.focus))
      throw new HttpError(400, `Table '${body.focus}' is not in the schema.`);

    let configured;
    try {
      configured = getProvider();
    } catch (e) {
      if (e instanceof AiConfigError) throw new HttpError(503, e.message);
      throw e;
    }
    // Past the daily quota or the global cap, the offline drafter answers instead.
    const { provider, notice } = await budgetedProvider({ provider: configured, perDay, key: ip, getDb });

    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(100_000)]);
    let result;
    try {
      result = await draftWithRetry({
        provider,
        schema: body.schema,
        request: body.message,
        history: body.history,
        focus: body.focus,
        signal,
      });
    } catch (e) {
      if (e instanceof AiProviderError) {
        console.error(`[ai] ${provider.name} failed:`, e.message);
        const status = e.status === 429 ? 429 : 502;
        throw new HttpError(
          status,
          status === 429
            ? "The AI provider is rate limiting requests. Try again shortly."
            : "The AI provider failed to respond. Try again.",
        );
      }
      if (signal.aborted) throw new HttpError(504, "The AI took too long to respond. Try a smaller request.");
      throw e;
    }

    const meta = {
      provider: provider.name,
      model: provider.model,
      attempts: result.attempts.length,
      usage: result.usage,
      ...(notice ? { notice } : {}),
    };
    if (!result.ok)
      return json(
        {
          ok: false,
          reply: result.reply,
          errors: result.errors,
          error: `The AI could not produce valid changes after ${result.attempts.length} attempts.`,
          ...meta,
        },
        { status: 422 },
      );
    return json({ ok: true, reply: result.reply, ops: result.ops, warnings: result.warnings, ...meta });
  } catch (e) {
    return errorResponse(e);
  }
}
