import { route } from "@/server/api";
import { sessionUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, json } from "@/server/http";
import { sharedView } from "@/server/projects/sharing";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * GET /api/share/:token — the shared project (read-only) with its comments.
 * Anyone with the token may read; unknown or revoked tokens are a 404.
 */

const perMinute = createRateLimiter({ limit: 60, windowMs: 60_000 });

export const GET = route<{ token: string }>(async (req, { token }) => {
  enforceRateLimit(perMinute, clientIp(req), "requests");
  const db = await getDb();
  return json(await sharedView(db, token, await sessionUser(req)));
});
