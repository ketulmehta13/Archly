import { z } from "zod";
import { PLAN_IDS } from "@/core/plans";
import {
  accountOf,
  changePassword,
  completeOnboarding,
  ONBOARDING_GOALS,
  ONBOARDING_ROLES,
  sendVerification,
  TEAM_SIZES,
  updateProfile,
} from "@/server/account/service";
import { authed, route } from "@/server/api";
import { enforceRateLimit, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * The signed-in user's account.
 *   GET   → { account } (plan and this month's usage included)
 *   PATCH → { name } or { currentPassword, newPassword }
 *   POST  → { action: "resend-verification" } or { action: "onboarding", role?, goal?, teamSize? }
 */

export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  return json({ account: await accountOf(db, user) });
});

const passwordLimiter = createRateLimiter({ limit: 5, windowMs: 15 * 60_000 });
const verifyLimiter = createRateLimiter({ limit: 3, windowMs: 10 * 60_000 });

const patchSchema = z.union([
  z.strictObject({ name: z.string().trim().min(1, "Enter your name.").max(80) }),
  z.strictObject({
    currentPassword: z.string().min(1, "Enter your current password.").max(200),
    newPassword: z.string().min(8, "Use at least 8 characters.").max(200),
  }),
]);

export const PATCH = route(async (req) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, patchSchema, 2_000);
  if ("name" in body) return json({ account: await accountOf(db, await updateProfile(db, user, body)) });
  enforceRateLimit(passwordLimiter, user.id, "password attempts");
  await changePassword(db, user, body.currentPassword, body.newPassword);
  return json({ ok: true });
});

const postSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("resend-verification") }),
  z.strictObject({
    action: z.literal("onboarding"),
    role: z.enum(ONBOARDING_ROLES).optional(),
    goal: z.enum(ONBOARDING_GOALS).optional(),
    teamSize: z.enum(TEAM_SIZES).optional(),
    plan: z.enum(PLAN_IDS).optional(),
  }),
]);

export const POST = route(async (req) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, postSchema, 2_000);
  if (body.action === "resend-verification") {
    enforceRateLimit(verifyLimiter, user.id, "verification emails");
    return json(await sendVerification(db, user, req));
  }
  const { action: _action, ...answers } = body;
  const plan = answers.plan ?? user.onboarding?.plan;
  return json({ account: await accountOf(db, await completeOnboarding(db, user, { ...answers, ...(plan ? { plan } : {}) })) });
});
