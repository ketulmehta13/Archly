import { z } from "zod";
import { route } from "@/server/api";
import { authSecret, consumeToken, hashPassword, pickSession, publicUser, revokeOtherSessions, sessionCookie, startSession } from "@/server/auth";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/** POST /api/auth/reset — { token, password } → sets the new password and signs in. Each link works once. */

const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

const bodySchema = z.strictObject({
  token: z.string().min(1).max(200),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
});

const EXPIRED = "This reset link has expired or was already used. Ask for a new one.";

export const POST = route(async (req) => {
  enforceRateLimit(limiter, clientIp(req), "reset attempts");
  const body = await readJson(req, bodySchema, 2048);
  const db = await getDb();
  const userId = await consumeToken(db, body.token, "reset");
  if (!userId) throw new HttpError(400, EXPIRED);
  const user = await db.users.update({ id: userId }, { passwordHash: await hashPassword(body.password) });
  if (!user) throw new HttpError(400, EXPIRED);
  authSecret(); // fails early in production without AUTH_SECRET
  const token = await startSession(db, user, req);
  // A new password signs out every other browser.
  await revokeOtherSessions(db, user, pickSession(() => token, authSecret())?.sid);
  return json({ user: publicUser(user) }, { headers: { "Set-Cookie": sessionCookie(token) } });
});
