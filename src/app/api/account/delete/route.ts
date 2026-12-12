import { z } from "zod";
import { deleteAccount } from "@/server/account/data";
import { authed, route } from "@/server/api";
import { clearedSessionHeaders } from "@/server/auth";
import { clientIp, enforceRateLimit, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/** POST /api/account/delete — { email, password }: permanently deletes this account, then signs out. */

const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });
const body = z.strictObject({ email: z.string().trim().max(254), password: z.string().max(200) });

export const POST = route(async (req) => {
  enforceRateLimit(limiter, clientIp(req), "attempts");
  const { user, db } = await authed(req);
  await deleteAccount(db, user, await readJson(req, body, 2_000));
  return json({ ok: true }, { headers: clearedSessionHeaders() });
});
