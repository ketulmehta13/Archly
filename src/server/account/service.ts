import { limitLabel } from "@/core/plans";
import type { PlanDef, PlanId } from "@/core/plans";
import { audit } from "@/server/admin/audit";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { consumeToken, issueToken } from "@/server/auth/tokens";
import { aiUsage, monthKey, userPlan } from "@/server/billing/service";
import type { Db, UserRecord } from "@/server/db/types";
import { appBaseUrl, emailEnabled, sendEmail } from "@/server/email";
import { HttpError } from "@/server/http";

/**
 * The signed-in user's own account: profile, password, email verification
 * and onboarding. Accounts saved before these features existed have none of
 * the new fields; every check here treats a missing field as the permissive
 * value (verified, onboarding done, regular user), so they are never blocked.
 */

export const isVerified = (u: Pick<UserRecord, "emailVerified">) => u.emailVerified !== false;
export const isAdmin = (u: Pick<UserRecord, "role">) => u.role === "admin";

export interface AccountDTO {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  isAdmin: boolean;
  onboardingPending: boolean;
  createdAt: number;
  plan: { id: PlanId; name: string };
  usage: { month: string; aiRequests: number; aiLimit: number | null; aiLimitLabel: string };
}

export async function accountOf(db: Db, user: UserRecord): Promise<AccountDTO> {
  const plan: PlanDef = await userPlan(db, user.id);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    emailVerified: isVerified(user),
    isAdmin: isAdmin(user),
    onboardingPending: user.onboardingPending === true,
    createdAt: user.createdAt,
    plan: { id: plan.id, name: plan.name },
    usage: {
      month: monthKey(),
      aiRequests: await aiUsage(db, user.id),
      aiLimit: plan.limits.aiRequestsPerMonth,
      aiLimitLabel: limitLabel(plan.limits.aiRequestsPerMonth),
    },
  };
}

export async function updateProfile(db: Db, user: UserRecord, patch: { name?: string }): Promise<UserRecord> {
  const name = patch.name?.trim().replace(/\s+/g, " ").slice(0, 80);
  if (name === undefined) return user;
  if (!name) throw new HttpError(400, "Enter your name.");
  return (await db.users.update({ id: user.id }, { name })) ?? user;
}

export async function changePassword(db: Db, user: UserRecord, current: string, next: string): Promise<void> {
  if (!(await verifyPassword(current, user.passwordHash))) throw new HttpError(400, "Your current password is incorrect.");
  if (next.length < 8) throw new HttpError(400, "Use at least 8 characters.");
  if (current === next) throw new HttpError(400, "Choose a password you haven't used here.");
  await db.users.update({ id: user.id }, { passwordHash: await hashPassword(next) });
  // Any outstanding reset link is no longer needed.
  await db.tokens.deleteMany({ userId: user.id, kind: "reset" });
  await audit(db, user, "account.password", `user:${user.id}`);
}

/**
 * Sends (or re-sends) the verification link. With email off outside
 * production, the link is returned so the flow can be finished locally.
 */
export async function sendVerification(
  db: Db,
  user: UserRecord,
  req: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<{ alreadyVerified: boolean; sent: boolean; devUrl?: string }> {
  if (isVerified(user)) return { alreadyVerified: true, sent: false };
  const token = await issueToken(db, user.id, "verify");
  const url = `${appBaseUrl(req, env)}/verify-email?token=${encodeURIComponent(token)}`;
  const { sent } = await sendEmail(
    {
      to: user.email,
      subject: "Confirm your email for Archly",
      text: `Hi ${user.name},\n\nConfirm your email address to finish setting up your Archly account:\n\n${url}\n\nThe link works once and expires in 7 days. If you didn't sign up, you can ignore this email.`,
    },
    env,
  );
  const devUrl = !emailEnabled(env) && env.NODE_ENV !== "production" ? url : undefined;
  return { alreadyVerified: false, sent, ...(devUrl ? { devUrl } : {}) };
}

/** Marks the account verified for a valid, unused, unexpired link. */
export async function verifyEmail(db: Db, token: string): Promise<UserRecord> {
  const userId = await consumeToken(db, token, "verify");
  if (!userId) throw new HttpError(400, "This link is invalid or has expired. Send a new one from Settings.");
  const user = await db.users.update({ id: userId }, { emailVerified: true, verifiedAt: Date.now() });
  if (!user) throw new HttpError(400, "This link is invalid or has expired.");
  return user;
}

export { ONBOARDING_GOALS, ONBOARDING_ROLES, TEAM_SIZES } from "@/core/onboarding";

export async function completeOnboarding(
  db: Db,
  user: UserRecord,
  answers: { role?: string; goal?: string; teamSize?: string; plan?: PlanId },
): Promise<UserRecord> {
  const onboarding = Object.fromEntries(Object.entries(answers).filter(([, v]) => v)) as UserRecord["onboarding"];
  return (await db.users.update({ id: user.id }, { onboarding, onboardingPending: false })) ?? user;
}
