import { z } from "zod";
import { route } from "@/server/api";
import { authSecret, DUMMY_HASH, publicUser, sessionCookie, startSession, verifyPassword } from "@/server/auth";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/** POST /api/auth/login — { email, password } → session cookie. */

const perIp = createRateLimiter({ limit: 10, windowMs: 60_000 });
const perEmail = createRateLimiter({ limit: 20, windowMs: 15 * 60_000 });

const bodySchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().max(200),
});

export const POST = route(async (req) => {
  enforceRateLimit(perIp, clientIp(req), "sign-in attempts");
  const body = await readJson(req, bodySchema, 4096);
  enforceRateLimit(perEmail, body.email, "sign-in attempts");
  const db = await getDb();
  authSecret(); // fails early in production without AUTH_SECRET
  const user = await db.users.findOne({ email: body.email });
  // Always run the hash so unknown emails take as long as wrong passwords.
  const ok = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, "Email or password is incorrect.");
  // Only an explicit suspension blocks: accounts without a status are active.
  if (user.status === "suspended")
    throw new HttpError(403, "This account is suspended. Contact support if you think this is a mistake.");
  // Bookkeeping only: a failed write never blocks signing in.
  await db.users.update({ id: user.id }, { lastLoginAt: Date.now() }).catch(() => null);
  return json({ user: publicUser(user) }, { headers: { "Set-Cookie": sessionCookie(await startSession(db, user, req)) } });
});
