import { z } from "zod";
import { PLAN_IDS } from "@/core/plans";
import { sendVerification } from "@/server/account/service";
import { assertFlag } from "@/server/admin/settings";
import { route } from "@/server/api";
import { authSecret, hashPassword, publicUser, sessionCookie, startSession } from "@/server/auth";
import { appBaseUrl } from "@/server/email";
import { sendTemplateEmail } from "@/server/notify";
import { DuplicateKeyError, getDb } from "@/server/db";
import { clientIp, enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { newId } from "@/server/projects/service";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/auth/register — { email, password, name?, plan? } → creates the
 * account, signs in and sends the verification email. The account works at
 * once; verification is asked for in onboarding and Settings. `devVerifyUrl`
 * is returned only outside production while email is off.
 */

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
  /** The plan picked on the pricing page, offered again at the end of onboarding. */
  plan: z.enum(PLAN_IDS).optional(),
});

export const POST = route(async (req) => {
  enforceRateLimit(limiter, clientIp(req), "attempts");
  const body = await readJson(req, bodySchema, 4096);
  const db = await getDb();
  await assertFlag(db, "signups");
  authSecret(); // fails early in production without AUTH_SECRET
  if (await db.users.findOne({ email: body.email })) throw new HttpError(409, TAKEN);

  const user = {
    id: newId("usr"),
    email: body.email,
    name: body.name || body.email.split("@")[0]!.slice(0, 80),
    passwordHash: await hashPassword(body.password),
    createdAt: Date.now(),
    emailVerified: false,
    onboardingPending: true,
    ...(body.plan && body.plan !== "free" ? { onboarding: { plan: body.plan } } : {}),
  };
  try {
    await db.users.insert(user);
  } catch (e) {
    if (e instanceof DuplicateKeyError) throw new HttpError(409, TAKEN);
    throw e;
  }
  // Email trouble must never fail the sign-up: the link can be re-sent from Settings.
  const verification = await sendVerification(db, user, req).catch((e: unknown) => {
    console.error("[auth] verification email failed:", e instanceof Error ? e.message : e);
    return null;
  });
  // The admin-editable welcome email (best effort, never blocks sign-up).
  await sendTemplateEmail(db, "welcome", user.email, { name: user.name, link: `${appBaseUrl(req)}/projects` });
  return json(
    { user: publicUser(user), ...(verification?.devUrl ? { devVerifyUrl: verification.devUrl } : {}) },
    { status: 201, headers: { "Set-Cookie": sessionCookie(await startSession(db, user, req)) } },
  );
});
