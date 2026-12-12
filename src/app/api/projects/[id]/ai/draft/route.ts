import { z } from "zod";
import { authed, route } from "@/server/api";
import { AiConfigError, AiProviderError, getProvider } from "@/server/ai";
import { budgetedProvider } from "@/server/ai/budget";
import { assertFlag, withAiLog } from "@/server/admin/settings";
import { MODULE_IDS } from "@/core/modules/common";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { takeProjectAiRequest } from "@/server/billing/service";
import { draftForProject, ownedProject } from "@/server/projects/service";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/projects/:id/ai/draft — { message } → { user, assistant } chat messages.
 * The assistant's draft ops are validated against the stored working copy but
 * NOT applied (apply them with /apply). Rate limited per user.
 */

export const maxDuration = 120;

const perMinute = createRateLimiter({ limit: 10, windowMs: 60_000 });
const perDay = createRateLimiter({ limit: 200, windowMs: 24 * 60 * 60_000 });
const perIpMinute = createRateLimiter({ limit: 20, windowMs: 60_000 });

const bodySchema = z.strictObject({
  message: z.string().trim().min(1, "Message is empty.").max(2000, "Message is too long (max 2000 characters)."),
  focus: z.string().trim().min(1).max(128).optional(),
  /** The module whose agent drafts (default: database). */
  module: z.enum(MODULE_IDS).optional(),
});

export const POST = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  enforceRateLimit(perMinute, user.id);
  enforceRateLimit(perIpMinute, clientIp(req));
  const { message, focus, module } = await readJson(req, bodySchema, 16_000);
  await assertFlag(db, "ai");
  // The plan's monthly allowance (402 with code "plan_limit" when it is used up).
  await takeProjectAiRequest(db, user.id, await ownedProject(db, user.id, id));

  let configured;
  try {
    configured = getProvider();
  } catch (e) {
    if (e instanceof AiConfigError) throw new HttpError(503, e.message);
    throw e;
  }
  // Past the daily quota or the global cap, the offline drafter answers instead.
  const budgeted = await budgetedProvider({ provider: configured, perDay, key: user.id, getDb });
  const { notice } = budgeted;
  const provider = withAiLog(budgeted.provider, db, { userId: user.id, projectId: id, kind: "draft" });

  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(100_000)]);
  try {
    const result = await draftForProject(db, user, id, message, provider, signal, focus, module);
    return json(notice ? { ...result, notice } : result);
  } catch (e) {
    if (e instanceof AiProviderError) {
      console.error(`[ai] ${provider.name} failed:`, e.message);
      const status = e.status === 429 ? 429 : 502;
      throw new HttpError(
        status,
        status === 429
          ? "The AI provider is rate limiting requests. Try again shortly."
          : e.status && e.status >= 500
            ? "The AI service is busy right now. Wait a moment and try again; your project is unchanged."
            : "The AI provider failed to respond. Try again.",
      );
    }
    if (signal.aborted) throw new HttpError(504, "The AI took too long to respond. Try a smaller request.");
    throw e;
  }
});
