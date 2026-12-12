"use client";

import { Check, CircleAlert, Loader2, MailCheck, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { DEV_VERIFY_KEY } from "@/components/auth/auth-form";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  GOAL_LABEL,
  ONBOARDING_GOALS,
  ONBOARDING_ROLES,
  ROLE_LABEL,
  TEAM_SIZE_LABEL,
  TEAM_SIZES,
} from "@/core/onboarding";
import type { OnboardingGoal, OnboardingRole, TeamSize } from "@/core/onboarding";
import { limitLabel, PAID_PLANS_ENABLED, priceLabel } from "@/core/plans";
import type { PlanDef, PlanId } from "@/core/plans";
import { api } from "@/lib/project-api";
import type { InviteInfo } from "@/lib/project-api";
import { cn } from "@/lib/utils";

/** The pages between sign-up and the first project: verify email, onboarding, accept an invitation. */

const message = (e: unknown, fallback = "Something went wrong.") => (e instanceof Error ? e.message : fallback);

function Card({ title, intro, children, wide }: { title: string; intro?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("surface w-full p-6", wide ? "max-w-2xl" : "max-w-sm")}>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      {intro && <p className="mt-1 text-sm text-muted-foreground">{intro}</p>}
      {children}
    </div>
  );
}

const Alert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-destructive">
    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {children}
  </p>
);

// ---------------------------------------------------------------- verify email

export function VerifyEmail({ token, signedIn }: { token: string; signedIn: boolean }) {
  const [state, setState] = useState<{ kind: "working" } | { kind: "done"; email: string } | { kind: "error"; error: string }>(
    token ? { kind: "working" } : { kind: "error", error: "This link is missing its code. Open it from the email again." },
  );

  useEffect(() => {
    if (!token) return;
    let live = true;
    api
      .verifyEmail(token)
      .then(({ user }) => live && setState({ kind: "done", email: user.email }))
      .catch((e: unknown) => live && setState({ kind: "error", error: message(e) }));
    return () => {
      live = false;
    };
  }, [token]);

  if (state.kind === "working")
    return (
      <Card title="Verifying your email">
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> One moment…
        </p>
      </Card>
    );
  if (state.kind === "done")
    return (
      <Card title="Email verified" intro={<>Thanks, {state.email} is confirmed.</>}>
        <Link href={signedIn ? "/projects" : "/login"} className={buttonVariants({ className: "mt-5 w-full" })}>
          {signedIn ? "Go to your projects" : "Sign in"}
        </Link>
      </Card>
    );
  return (
    <Card title="We couldn't verify this link">
      <Alert>{state.error}</Alert>
      <p className="mt-3 text-sm text-muted-foreground">
        Links work for 7 days and only once. {signedIn ? "Send a new one from Settings." : "Sign in to send a new one."}
      </p>
      <Link
        href={signedIn ? "/settings?tab=profile" : "/login"}
        className={buttonVariants({ variant: "outline", className: "mt-5 w-full" })}
      >
        {signedIn ? "Open Settings" : "Sign in"}
      </Link>
    </Card>
  );
}

// ---------------------------------------------------------------- verification notice

export function VerifyNotice({ email, compact }: { email: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ devUrl?: string; sent: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Right after sign-up in development (email off), show the link we were given.
  useEffect(() => {
    const devUrl = sessionStorage.getItem(DEV_VERIFY_KEY);
    if (devUrl) setSent({ devUrl, sent: false });
  }, []);

  const resend = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.resendVerification();
      if (res.alreadyVerified) window.location.reload();
      else setSent(res);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("flex items-start gap-3 rounded-lg bg-muted/60 p-3 text-sm", !compact && "mt-5")}>
      <MailCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p>
          Confirm <span className="font-medium">{email}</span> with the link we sent. You can keep working meanwhile.
        </p>
        {sent?.devUrl ? (
          <p className="mt-1">
            Email is off in development, so here is the link:{" "}
            <a href={sent.devUrl} className="font-medium text-primary hover:underline">
              verify the email
            </a>
            .
          </p>
        ) : sent ? (
          <p className="mt-1 text-muted-foreground">{sent.sent ? "Sent. Check your inbox and spam." : "Email is off, so nothing was sent."}</p>
        ) : (
          <button
            type="button"
            onClick={() => void resend()}
            disabled={busy}
            className="mt-1 font-medium text-primary hover:underline disabled:opacity-60"
          >
            {busy ? "Sending…" : "Send the link again"}
          </button>
        )}
        {error && <p className="mt-1 text-destructive">{error}</p>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- onboarding

function Chips<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T | undefined;
  onChange: (v: T | undefined) => void;
}) {
  return (
    <fieldset className="mt-5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value === o;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? undefined : o)}
              className={cn(
                "h-8 rounded-full border px-3 text-[13px] transition-colors",
                on ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {labels[o]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function PlanCards({
  plans,
  value,
  onChange,
  current,
}: {
  plans: PlanDef[];
  value: PlanId;
  onChange: (id: PlanId) => void;
  current?: PlanId;
}) {
  return (
    <div role="radiogroup" aria-label="Plan" className="grid gap-3 sm:grid-cols-3">
      {plans.map((p) => {
        const on = value === p.id;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(p.id)}
            className={cn(
              "flex flex-col rounded-xl border p-4 text-left transition-colors",
              on ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50",
            )}
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              {p.name}
              {current === p.id ? (
                <span className="rounded-full bg-muted px-1.5 py-px text-[10px] font-medium text-muted-foreground">Current</span>
              ) : p.highlighted ? (
                <span className="rounded-full bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary">Popular</span>
              ) : null}
            </span>
            <span className="mt-1 text-lg font-semibold tracking-tight">
              {priceLabel(p)}
              {p.priceMonthly > 0 && <span className="text-xs font-normal text-muted-foreground"> / month</span>}
            </span>
            <span className="mt-1 text-xs text-muted-foreground">{p.tagline}</span>
            <ul className="mt-3 space-y-1 text-xs">
              <li>{limitLabel(p.limits.projects)} projects</li>
              <li>{limitLabel(p.limits.aiRequestsPerMonth)} AI requests a month</li>
              <li>
                {limitLabel(p.limits.members)} {p.limits.members === 1 ? "member" : "members"}
              </li>
              <li className={cn(!p.limits.starterExport && "text-muted-foreground line-through")}>Starter project export</li>
              <li className={cn(!p.limits.githubIssues && "text-muted-foreground line-through")}>GitHub issues and PRs</li>
            </ul>
          </button>
        );
      })}
    </div>
  );
}

export function Onboarding({
  name,
  email,
  emailVerified,
  plans,
  chosenPlan,
  next,
}: {
  name: string;
  email: string;
  emailVerified: boolean;
  plans: PlanDef[];
  chosenPlan: PlanId;
  next: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [role, setRole] = useState<OnboardingRole>();
  const [goal, setGoal] = useState<OnboardingGoal>();
  const [teamSize, setTeamSize] = useState<TeamSize>();
  const [plan, setPlan] = useState<PlanId>(chosenPlan);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = plans.find((p) => p.id === plan);

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      if (PAID_PLANS_ENABLED && selected && selected.priceMonthly > 0) await api.requestPlan(selected.id, "Chosen during sign-up");
      await api.finishOnboarding({ role, goal, teamSize, ...(PAID_PLANS_ENABLED ? { plan } : {}) });
      router.replace(next);
      router.refresh();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  const first = name.split(/\s+/)[0] || "there";
  return (
    <div className="w-full max-w-2xl">
      <ol className="mb-4 flex items-center gap-2 text-xs text-muted-foreground" aria-label="Steps">
        {(PAID_PLANS_ENABLED ? ["About you", "Your plan"] : ["About you"]).map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            {i > 0 && <span className="h-px w-6 bg-border" aria-hidden />}
            <span
              className={cn(
                "grid size-5 place-items-center rounded-full border text-[11px]",
                step > i + 1 ? "border-primary bg-primary text-primary-foreground" : step === i + 1 && "border-primary text-foreground",
              )}
            >
              {step > i + 1 ? <Check className="size-3" aria-hidden /> : i + 1}
            </span>
            <span className={cn(step === i + 1 && "font-medium text-foreground")} aria-current={step === i + 1 ? "step" : undefined}>
              {s}
            </span>
          </li>
        ))}
      </ol>
      {step === 1 ? (
        <Card wide title={`Welcome to Archly, ${first}`} intro="Three quick questions so the examples fit you. Skip any of them.">
          {!emailVerified && <VerifyNotice email={email} />}
          <Chips label="What do you do?" options={ONBOARDING_ROLES} labels={ROLE_LABEL} value={role} onChange={setRole} />
          <Chips label="What brings you here?" options={ONBOARDING_GOALS} labels={GOAL_LABEL} value={goal} onChange={setGoal} />
          <Chips label="How big is your team?" options={TEAM_SIZES} labels={TEAM_SIZE_LABEL} value={teamSize} onChange={setTeamSize} />
          <div className="mt-6 flex justify-end">
            {/* Paid plans off for the demo (PAID_PLANS_ENABLED in src/core/plans.ts): the plan step is kept but skipped. */}
            {PAID_PLANS_ENABLED ? (
              <Button onClick={() => setStep(2)}>Continue</Button>
            ) : (
              <Button onClick={() => void finish()} disabled={busy}>
                {busy && <Loader2 className="animate-spin" />} Start building
              </Button>
            )}
          </div>
          {!PAID_PLANS_ENABLED && error && <Alert>{error}</Alert>}
        </Card>
      ) : (
        <Card
          wide
          title="Pick a plan"
          intro="Start free and upgrade whenever you need more. Paid plans are switched on once the payment is confirmed."
        >
          <div className="mt-5">
            <PlanCards plans={plans} value={plan} onChange={setPlan} />
          </div>
          {selected && selected.priceMonthly > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              You&apos;ll start on Free right away. We&apos;ll send the {selected.name} request for approval, and you can follow it in
              Settings → Plan.
            </p>
          )}
          {error && <Alert>{error}</Alert>}
          <div className="mt-6 flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={() => setStep(1)} disabled={busy}>
              Back
            </Button>
            <Button onClick={() => void finish()} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {selected && selected.priceMonthly > 0 ? `Request ${selected.name} and start` : "Start building"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- invitation

export function InviteCard({
  token,
  invite,
  signedInAs,
}: {
  token: string;
  invite: InviteInfo | null;
  signedInAs: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const here = `/invite/${encodeURIComponent(token)}`;

  if (!invite)
    return (
      <Card title="Invitation not found" intro="This link doesn't exist or was withdrawn. Ask the person who invited you for a new one.">
        <Link href="/" className={buttonVariants({ variant: "outline", className: "mt-5 w-full" })}>
          Go to Archly
        </Link>
      </Card>
    );

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.acceptInvite(token);
      router.replace("/projects");
      router.refresh();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  const intro = (
    <>
      {invite.inviterName} invited <span className="font-medium text-foreground">{invite.email}</span> to the workspace{" "}
      <span className="font-medium text-foreground">{invite.workspaceName}</span> as {invite.role === "editor" ? "an editor" : "a viewer"}.
    </>
  );

  return (
    <Card title={`Join ${invite.workspaceName}`} intro={intro}>
      <div className="mt-5 flex items-center gap-3 rounded-lg bg-muted/60 p-3 text-sm">
        <Users className="size-4 shrink-0 text-primary" aria-hidden />
        {invite.role === "editor" ? "Editors can change every project in the workspace." : "Viewers can open and comment, but not edit."}
      </div>
      {invite.status === "expired" ? (
        <Alert>This invitation has expired. Ask {invite.inviterName} to send a new one.</Alert>
      ) : invite.status === "accepted" ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">This invitation was already accepted.</p>
          <Link href="/projects" className={buttonVariants({ className: "mt-5 w-full" })}>
            Go to your projects
          </Link>
        </>
      ) : !signedInAs ? (
        <div className="mt-5 grid gap-2">
          <Link href={`/register?next=${encodeURIComponent(here)}`} className={buttonVariants({ className: "w-full" })}>
            Create an account to join
          </Link>
          <Link href={`/login?next=${encodeURIComponent(here)}`} className={buttonVariants({ variant: "outline", className: "w-full" })}>
            I already have an account
          </Link>
          <p className="text-center text-xs text-muted-foreground">Use {invite.email}.</p>
        </div>
      ) : signedInAs.toLowerCase() !== invite.email ? (
        <>
          <Alert>
            You&apos;re signed in as {signedInAs}. This invitation is for {invite.email}: sign out, then sign in with that address.
          </Alert>
          <Button
            variant="outline"
            className="mt-5 w-full"
            onClick={() =>
              void api
                .logout()
                .then(() => router.replace(`/login?next=${encodeURIComponent(here)}`))
                .catch((e: unknown) => setError(message(e)))
            }
          >
            Sign out
          </Button>
          {error && <Alert>{error}</Alert>}
        </>
      ) : (
        <>
          {error && <Alert>{error}</Alert>}
          <Button className="mt-5 w-full" onClick={() => void accept()} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Accept and open the workspace
          </Button>
        </>
      )}
    </Card>
  );
}
