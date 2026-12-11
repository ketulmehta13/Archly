import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { PLAN_IDS } from "@/core/plans";
import type { PlanId } from "@/core/plans";
import { safeNext } from "@/lib/safe-next";
import { pageUser } from "@/server/auth";

export const metadata: Metadata = { title: "Create an account" };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; plan?: string | string[] }>;
}) {
  const { next, plan: planParam } = await searchParams;
  const asked = Array.isArray(planParam) ? planParam[0] : planParam;
  const plan = PLAN_IDS.find((p): p is PlanId => p === asked);
  const target = safeNext(Array.isArray(next) ? next[0] : next);
  if (await pageUser()) redirect(target);
  return (
    <AuthShell>
      <AuthForm mode="register" next={target} plan={plan} />
    </AuthShell>
  );
}
