import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Onboarding } from "@/components/account/journey";
import { AuthShell } from "@/components/auth/auth-shell";
import { safeNext } from "@/lib/safe-next";
import { isVerified } from "@/server/account/service";
import { pageUser } from "@/server/auth";
import { listPlans } from "@/server/billing/service";
import { getDb } from "@/server/db";

export const metadata: Metadata = { title: "Welcome" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const target = safeNext(Array.isArray(next) ? next[0] : next);
  const user = await pageUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/onboarding")}`);
  // Only new accounts are onboarded; everyone else (older accounts included) goes straight on.
  if (user.onboardingPending !== true) redirect(target);
  const plans = (await listPlans(await getDb())).filter((p) => p.active);
  const chosen = plans.find((p) => p.id === user.onboarding?.plan)?.id ?? "free";
  return (
    <AuthShell>
      <Onboarding
        name={user.name}
        email={user.email}
        emailVerified={isVerified(user)}
        plans={plans}
        chosenPlan={chosen}
        next={target}
      />
    </AuthShell>
  );
}
