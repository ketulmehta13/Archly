import { z } from "zod";
import { route } from "@/server/api";
import { authSecret, createSessionToken, hashPassword, publicUser, sessionCookie } from "@/server/auth";
import { DuplicateKeyError, getDb } from "@/server/db";
import { clientIp, enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { newId } from "@/server/projects/service";
import { createRateLimiter } from "@/server/rate-limit";

/** POST /api/auth/register — { email, password, name? } → creates the account and signs in. */

const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
const TAKEN = "An account with this email already exists. Sign in instead.";

const bodySchema = z.strictObject({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.email("Enter a valid email address.")),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
  name: z.string().trim().max(80).optional(),
});

export const POST = route(async (req) => {
  enforceRateLimit(limiter, clientIp(req), "attempts");
  const body = await readJson(req, bodySchema, 4096);
  const db = await getDb();
  const secret = authSecret();
  if (await db.users.findOne({ email: body.email })) throw new HttpError(409, TAKEN);

  const user = {
    id: newId("usr"),
    email: body.email,
    name: body.name || body.email.split("@")[0]!.slice(0, 80),
    passwordHash: await hashPassword(body.password),
    createdAt: Date.now(),
  };
  try {
    await db.users.insert(user);
  } catch (e) {
    if (e instanceof DuplicateKeyError) throw new HttpError(409, TAKEN);
    throw e;
  }
  return json(
    { user: publicUser(user) },
    { status: 201, headers: { "Set-Cookie": sessionCookie(createSessionToken(user.id, secret)) } },
  );
});
