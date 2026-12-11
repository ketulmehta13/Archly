import { PauseCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { buttonVariants } from "@/components/ui/button";
import { PLAN_IDS } from "@/core/plans";
import type { PlanId } from "@/core/plans";
import { safeNext } from "@/lib/safe-next";
import { pageSettings } from "@/server/admin/settings";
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
  if (!(await pageSettings()).flags.signups) {
    return (
      <AuthShell>
        <div className="surface w-full max-w-sm p-8 text-center">
          <PauseCircle className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">Sign-ups are paused</h1>
          <p className="mt-2 text-[13px] text-muted-foreground">
            We aren&apos;t taking new accounts right now. If you already have one, you can still sign in.
          </p>
          <Link href={`/login?next=${encodeURIComponent(target)}`} className={buttonVariants({ className: "mt-6 w-full" })}>
            Sign in
          </Link>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      <AuthForm mode="register" next={target} plan={plan} />
    </AuthShell>
  );
}
