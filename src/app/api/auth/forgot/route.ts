import { z } from "zod";
import { route } from "@/server/api";
import { issueToken } from "@/server/auth";
import { getDb } from "@/server/db";
import { appBaseUrl, emailEnabled, sendEmail } from "@/server/email";
import { clientIp, enforceRateLimit, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/auth/forgot — { email } → emails a one-hour reset link. The answer
 * is the same whether or not the account exists, so it cannot be used to find
 * out who has one. With email off in development, the link is also returned
 * (and printed in the server console) so local accounts can be recovered.
 */

const perIp = createRateLimiter({ limit: 5, windowMs: 60_000 });
const perEmail = createRateLimiter({ limit: 3, windowMs: 15 * 60_000 });

const bodySchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address.")),
});

export const POST = route(async (req) => {
  enforceRateLimit(perIp, clientIp(req), "reset requests");
  const { email } = await readJson(req, bodySchema, 2048);
  enforceRateLimit(perEmail, email, "reset requests");
  const db = await getDb();
  const user = await db.users.findOne({ email });
  const dev = process.env.NODE_ENV !== "production" && !emailEnabled();
  let devResetUrl: string | undefined;
  if (user) {
    const token = await issueToken(db, user.id, "reset");
    const url = `${appBaseUrl(req)}/reset-password?token=${encodeURIComponent(token)}`;
    await sendEmail({
      to: user.email,
      subject: "Reset your Archly password",
      text: [
        `Hi ${user.name},`,
        "",
        "Someone (hopefully you) asked to reset the password of your Archly account.",
        "Open this link within an hour to choose a new one:",
        "",
        url,
        "",
        "If it wasn't you, ignore this email: your password stays the same.",
      ].join("\n"),
    });
    if (dev) devResetUrl = url;
  }
  return json({ ok: true, ...(dev ? { emailOff: true, devResetUrl: devResetUrl ?? null } : {}) });
});
