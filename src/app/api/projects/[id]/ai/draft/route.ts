import { z } from "zod";
import { authed, route } from "@/server/api";
import { AiConfigError, AiProviderError, getProvider } from "@/server/ai";
import { enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { draftForProject } from "@/server/projects/service";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/projects/:id/ai/draft — { message } → { user, assistant } chat messages.
 * The assistant's draft ops are validated against the stored working copy but
 * NOT applied (apply them with /apply). Rate limited per user.
 */

export const maxDuration = 120;

const perMinute = createRateLimiter({ limit: 10, windowMs: 60_000 });
const perDay = createRateLimiter({ limit: 200, windowMs: 24 * 60 * 60_000 });

const bodySchema = z.strictObject({
  message: z.string().trim().min(1, "Message is empty.").max(2000, "Message is too long (max 2000 characters)."),
  focus: z.string().trim().min(1).max(128).optional(),
});

export const POST = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  enforceRateLimit(perMinute, user.id);
  enforceRateLimit(perDay, user.id);
  const { message, focus } = await readJson(req, bodySchema, 16_000);

  let provider;
  try {
    provider = getProvider();
  } catch (e) {
    if (e instanceof AiConfigError) throw new HttpError(503, e.message);
    throw e;
  }

  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(100_000)]);
  try {
    return json(await draftForProject(db, user, id, message, provider, signal, focus));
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
});
