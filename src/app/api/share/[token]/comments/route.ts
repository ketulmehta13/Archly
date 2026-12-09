import { route } from "@/server/api";
import { sessionUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, json, readJson } from "@/server/http";
import { commentBodySchema } from "@/server/projects/comment-input";
import { sharedAddComment } from "@/server/projects/sharing";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/share/:token/comments — { target, body, authorName? } on a
 * "comment" link. Guests must give a name; signed-in users comment as themselves.
 */

const perMinute = createRateLimiter({ limit: 10, windowMs: 60_000 });
const perDay = createRateLimiter({ limit: 200, windowMs: 24 * 60 * 60_000 });

export const POST = route<{ token: string }>(async (req, { token }) => {
  const ip = clientIp(req);
  enforceRateLimit(perMinute, ip, "comments");
  enforceRateLimit(perDay, ip, "comments");
  const input = await readJson(req, commentBodySchema, 8_000);
  const db = await getDb();
  return json({ comment: await sharedAddComment(db, token, await sessionUser(req), input) }, { status: 201 });
});
