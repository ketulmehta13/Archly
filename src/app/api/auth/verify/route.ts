import { z } from "zod";
import { verifyEmail } from "@/server/account/service";
import { route } from "@/server/api";
import { publicUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/auth/verify — { token } from the emailed link → marks the email
 * verified. Works without being signed in (the link may be opened on another
 * device); the token itself proves ownership of the address.
 */

const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
const bodySchema = z.strictObject({ token: z.string().trim().min(1).max(200) });

export const POST = route(async (req) => {
  enforceRateLimit(limiter, clientIp(req), "attempts");
  const { token } = await readJson(req, bodySchema, 1_000);
  const user = await verifyEmail(await getDb(), token);
  return json({ user: publicUser(user) });
});
