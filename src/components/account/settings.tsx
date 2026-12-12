"use client";

import {
  ArrowLeft,
  Check,
  Copy,
  CreditCard,
  Download,
  Monitor,
  LifeBuoy,
  Loader2,
  LogOut,
  MessageSquarePlus,
  MoreHorizontal,
  Send,
  ShieldCheck,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { toast, Toaster } from "sonner";
import { PasswordInput } from "@/components/auth/password-input";
import { useIsDark } from "@/components/theme";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/fields";
import { ConfirmDialog, Drawer, Menu } from "@/components/ui/overlays";
import { TICKET_CATEGORIES, TICKET_CATEGORY_LABEL } from "@/core/site";
import type { TicketCategory } from "@/core/site";
import { atLimit, limitLabel, PAID_PLANS_ENABLED, priceLabel } from "@/core/plans";
import type { PlanId } from "@/core/plans";
import { api } from "@/lib/project-api";
import type { AccountDTO, BillingDTO, MemberDTO, MembersDTO, SessionDTO, TicketRecord, WorkspaceRole } from "@/lib/project-api";
import { toastError } from "@/lib/toast-error";
import { cn } from "@/lib/utils";
import { PlanCards, VerifyNotice } from "./journey";

/** Account settings: profile, password, the workspace's plan and usage, its members, and support requests. */

const SETTINGS_TABS = ["profile", "security", "plan", "members", "help"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

const TAB: Record<SettingsTab, { label: string; icon: ReactNode }> = {
  profile: { label: "Profile", icon: <User /> },
  security: { label: "Security", icon: <ShieldCheck /> },
  plan: { label: PAID_PLANS_ENABLED ? "Plan and usage" : "Usage", icon: <CreditCard /> },
  members: { label: "Members", icon: <Users /> },
  help: { label: "Help", icon: <LifeBuoy /> },
};

interface CurrentWorkspace {
  id: string;
  name: string;
  personal: boolean;
  role: WorkspaceRole;
}

// A fixed locale so the server render and the browser agree (no hydration mismatch).
const date = (ts: number) => new Date(ts).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });

function Section({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="surface">
      <div className="p-5">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
        <div className="mt-4">{children}</div>
      </div>
      {footer && <div className="flex items-center justify-end gap-2 border-t px-5 py-3">{footer}</div>}
    </section>
  );
}

const Skeleton = ({ className }: { className?: string }) => <div className={cn("animate-pulse rounded-md bg-muted", className)} />;

// ---------------------------------------------------------------- profile

function ProfileTab({ account, onChange }: { account: AccountDTO; onChange: (a: AccountDTO) => void }) {
  const [name, setName] = useState(account.name);
  const [busy, setBusy] = useState(false);
  const dirty = name.trim() !== account.name && name.trim().length > 0;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty) return;
    setBusy(true);
    try {
      const r = await api.updateName(name.trim());
      onChange(r.account);
      toast.success("Name saved");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void save(e)}>
        <Section
          title="Profile"
          description="How you appear to people in your workspaces."
          footer={
            <Button type="submit" size="sm" disabled={!dirty || busy}>
              {busy && <Loader2 className="animate-spin" />} Save
            </Button>
          }
        >
          <div className="grid max-w-md gap-1.5">
            <Label htmlFor="name">Name</Label>
            <Input id="name" className="h-9" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </Section>
      </form>
      <Section title="Email" description="Used to sign in and for invitations.">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{account.email}</span>
          {account.emailVerified ? (
            <span className="rounded-full bg-added/10 px-2 py-0.5 text-[11px] font-medium text-added">Verified</span>
          ) : (
            <span className="rounded-full bg-modified/10 px-2 py-0.5 text-[11px] font-medium text-modified">Not verified</span>
          )}
        </div>
        {!account.emailVerified && (
          <div className="mt-3">
            <VerifyNotice email={account.email} compact />
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Member since {date(account.createdAt)}.</p>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------- password

const ago = (ts: number) => {
  const m = Math.round((Date.now() - ts) / 60_000);
  if (m < 2) return "Active now";
  if (m < 60) return `Active ${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `Active ${h} h ago`;
  return `Active ${date(ts)}`;
};

function SessionsCard() {
  const [sessions, setSessions] = useState<SessionDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const load = useCallback(() => {
    api
      .sessions()
      .then((r) => (setSessions(r.sessions), setError(null)))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't load your devices."));
  }, []);
  useEffect(load, [load]);

  const end = async (id: string | "others") => {
    setBusy(id);
    try {
      const r = id === "others" ? await api.endOtherSessions() : await api.endSession(id);
      setSessions(r.sessions);
      toast.success(id === "others" ? "Signed out of every other device" : "Device signed out");
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };
  const others = (sessions ?? []).filter((s) => !s.current).length;

  return (
    <Section
      title="Where you're signed in"
      description="Browsers signed in to this account. Sign out any you don't recognise, then change your password."
      footer={
        <Button size="sm" variant="outline" disabled={busy !== null || !sessions} onClick={() => setConfirmOthers(true)}>
          {busy === "others" ? <Loader2 className="animate-spin" /> : <LogOut />} Log out other devices
        </Button>
      }
    >
      {error ? (
        <p className="text-sm text-destructive">
          {error}{" "}
          <button type="button" className="underline" onClick={load}>
            Try again
          </button>
        </p>
      ) : !sessions ? (
        <Skeleton className="h-24" />
      ) : sessions.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          This browser signed in before device lists existed. Sign out and in again to see it here.
        </p>
      ) : (
        <ul className="divide-y text-[13px]" aria-label="Signed-in devices">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0">
              <Monitor className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{s.device}</span>
                {s.current && (
                  <span className="ml-2 rounded-full bg-added/10 px-2 py-0.5 text-[11px] font-medium text-added">This browser</span>
                )}
                <span className="block text-xs text-muted-foreground">
                  {s.current ? "Active now" : ago(s.lastSeenAt)} · signed in {date(s.createdAt)}
                  {s.ip && ` · ${s.ip}`}
                </span>
              </span>
              {!s.current && (
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void end(s.id)}>
                  {busy === s.id && <Loader2 className="animate-spin" />} Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirmOthers}
        onOpenChange={setConfirmOthers}
        title="Log out other devices?"
        description={`Every browser except this one is signed out${others ? ` (${others} listed here, plus any older sign-ins)` : ""}. They'll need your password to sign in again.`}
        confirmLabel="Log out other devices"
        destructive
        onConfirm={() => void end("others")}
      />
    </Section>
  );
}

function DeleteAccountCard({ email }: { email: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [exported, setExported] = useState(false);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  const remove = async (e: FormEvent) => {
    e.preventDefault();
    if (!exported || !matches || !password) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount(typed.trim(), password);
      router.replace("/?deleted=1");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete the account.");
      setBusy(false);
    }
  };

  return (
    <Section
      title="Delete account"
      description="Permanently deletes your account, your personal workspace and every project in workspaces you own. This can't be undone."
      footer={
        <Button size="sm" variant="destructive" onClick={() => setOpen(true)}>
          Delete account…
        </Button>
      }
    >
      <p className="text-[13px] text-muted-foreground">
        You&apos;ll be asked to download your data first. If you own a workspace other people use, transfer it in Members before deleting.
      </p>
      <Drawer
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        width="w-[min(100vw,480px)]"
        title="Delete your account"
        description="Two steps: keep a copy of your data, then confirm."
      >
        <form id="delete-account" onSubmit={(e) => void remove(e)} className="grid gap-5 text-[13px]">
          <div>
            <p className="font-medium">1. Download your data</p>
            <p className="mt-0.5 text-muted-foreground">
              A JSON file with your profile, projects (with every version and AI conversation), comments and support requests.
            </p>
            <a
              href="/api/account/export"
              download
              onClick={() => setExported(true)}
              className={cn(buttonVariants({ size: "sm", variant: exported ? "outline" : "default" }), "mt-2")}
            >
              {exported ? <Check /> : <Download />} {exported ? "Downloaded" : "Download my data"}
            </a>
          </div>
          <fieldset disabled={!exported} className="grid gap-3 disabled:opacity-50">
            <legend className="font-medium">2. Confirm</legend>
            <div className="grid gap-1.5">
              <Label htmlFor="delete-email">
                Type your email, <span className="font-medium">{email}</span>
              </Label>
              <Input id="delete-email" className="h-9" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="delete-password">Password</Label>
              <PasswordInput
                id="delete-password"
                className="h-9"
                autoComplete="current-password"
                maxLength={200}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={busy || !exported || !matches || !password}>
              {busy && <Loader2 className="animate-spin" />} Delete my account
            </Button>
          </div>
        </form>
      </Drawer>
    </Section>
  );
}

function SecurityTab({ email }: { email: string }) {
  return (
    <div className="space-y-4">
      <PasswordForm />
      <SessionsCard />
      <DeleteAccountCard email={email} />
    </div>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next !== confirm) return setError("The new passwords don't match.");
    if (next === current) return setError("Choose a password different from the current one.");
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      toast.success("Password changed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Section
        title="Password"
        description="Other devices stay signed in (use “Log out other devices” below). Forgot it? Sign out and use “Forgot password” on the sign-in page."
        footer={
          <Button type="submit" size="sm" disabled={busy || !current || next.length < 8 || !confirm}>
            {busy && <Loader2 className="animate-spin" />} Change password
          </Button>
        }
      >
        <div className="grid max-w-md gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="current-password">Current password</Label>
            <PasswordInput
              id="current-password"
              className="h-9"
              autoComplete="current-password"
              required
              maxLength={200}
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-password">New password</Label>
            <PasswordInput
              id="new-password"
              className="h-9"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={200}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">At least 8 characters.</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="confirm-password">Repeat the new password</Label>
            <PasswordInput
              id="confirm-password"
              className="h-9"
              autoComplete="new-password"
              required
              maxLength={200}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </Section>
    </form>
  );
}

// ---------------------------------------------------------------- plan and usage

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit === null ? 0 : limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
  const full = atLimit(limit, used);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span>{label}</span>
        <span className={cn("tabular-nums text-muted-foreground", full && "font-medium text-destructive")}>
          {used.toLocaleString("en-IN")} / {limitLabel(limit)}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        {limit !== null && (
          <div
            className={cn("h-full rounded-full", full ? "bg-destructive" : pct >= 80 ? "bg-modified" : "bg-primary")}
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}

const STATUS_LABEL = { pending: "Waiting", approved: "Approved", rejected: "Declined", cancelled: "Cancelled" } as const;

function PlanTab() {
  const router = useRouter();
  const [data, setData] = useState<BillingDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<PlanId | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmFree, setConfirmFree] = useState(false);

  const load = useCallback(() => {
    api
      .billing()
      .then((b) => {
        setData(b);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't load the plan."));
  }, []);
  useEffect(load, [load]);

  if (error)
    return (
      <Section title="Plan and usage">
        <p className="text-sm text-destructive">{error}</p>
        <Button size="sm" variant="outline" className="mt-3" onClick={load}>
          Try again
        </Button>
      </Section>
    );
  if (!data)
    return (
      <div className="space-y-4">
        <Skeleton className="h-44" />
        <Skeleton className="h-64" />
      </div>
    );

  const owner = data.workspace.role === "owner";
  const selected = choice ?? data.pending?.plan ?? data.plan.id;
  const target = data.plans.find((p) => p.id === selected);
  const change = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const r = await api.requestPlan(target.id);
      toast.success(r.applied ? `This workspace is now on ${target.name}` : `${target.name} requested`, {
        description: r.applied ? undefined : "We'll switch the plan on as soon as the payment is confirmed.",
      });
      setChoice(null);
      load();
      router.refresh();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (id: string) => {
    setBusy(true);
    try {
      await api.cancelPlanRequest(id);
      toast.success("Request cancelled");
      setChoice(null);
      load();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const limits = data.plan.limits;
  const canRequest = owner && target && target.id !== data.plan.id && !(data.pending && data.pending.plan === target.id);
  return (
    <div className="space-y-4">
      <Section
        title={PAID_PLANS_ENABLED ? `${data.plan.name} plan` : "Usage"}
        description={
          PAID_PLANS_ENABLED ? (
            <>
              {data.workspace.name} · {priceLabel(data.plan)}
              {data.plan.priceMonthly > 0 ? " a month" : ""}
              {data.workspace.planSince ? ` · since ${date(data.workspace.planSince)}` : ""}
            </>
          ) : (
            `${data.workspace.name} · Archly is free to use right now: no limits on projects, members or exports.`
          )
        }
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Meter label="Projects" used={data.usage.projects} limit={limits.projects} />
          <Meter label={`Your AI requests (${data.usage.month})`} used={data.usage.aiRequests} limit={limits.aiRequestsPerMonth} />
          <Meter label="Members and invites" used={data.usage.members + data.usage.openInvites} limit={limits.members} />
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          Starter project export: {limits.starterExport ? "included" : "not included"} · GitHub issues and PRs:{" "}
          {limits.githubIssues ? "included" : "not included"}. AI requests reset on the 1st of each month.
        </p>
      </Section>

      {/* Paid plans off for the demo (PAID_PLANS_ENABLED in src/core/plans.ts): upgrade requests, plan change and history are kept but not shown. */}
      {PAID_PLANS_ENABLED && data.pending && (
        <div className="surface flex flex-wrap items-center gap-3 border-primary/30 bg-primary/5 p-4 text-sm">
          <CreditCard className="size-4 text-primary" aria-hidden />
          <p className="min-w-0 flex-1">
            <span className="font-medium">
              {data.plans.find((p) => p.id === data.pending?.plan)?.name ?? data.pending.plan} requested on {date(data.pending.createdAt)}.
            </span>{" "}
            <span className="text-muted-foreground">
              {data.payments.configured
                ? "Complete the payment and the plan switches on automatically."
                : "Online payment is being set up: our team confirms the payment with you and switches the plan on, usually within a working day."}
            </span>
          </p>
          {owner && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void cancel(data.pending!.id)}>
              Cancel request
            </Button>
          )}
        </div>
      )}

      {PAID_PLANS_ENABLED && (
      <Section
        title="Change plan"
        description={owner ? "Upgrades start once the payment is confirmed. Moving to Free is immediate." : "Only the workspace owner can change the plan."}
        footer={
          owner ? (
            <Button
              size="sm"
              disabled={!canRequest || busy}
              onClick={() => (target?.priceMonthly === 0 ? setConfirmFree(true) : void change())}
            >
              {busy && <Loader2 className="animate-spin" />}
              {!target || target.id === data.plan.id
                ? "Current plan"
                : target.priceMonthly === 0
                  ? "Switch to Free"
                  : data.pending?.plan === target.id
                    ? "Requested"
                    : `Request ${target.name}`}
            </Button>
          ) : undefined
        }
      >
        <PlanCards plans={data.plans} value={selected} onChange={(id) => owner && setChoice(id)} current={data.plan.id} />
      </Section>
      )}

      {PAID_PLANS_ENABLED && data.history.length > 0 && (
        <Section title="History">
          <ul className="divide-y text-[13px]">
            {data.history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="w-28 shrink-0 text-muted-foreground tabular-nums">{date(h.createdAt)}</span>
                <span className="min-w-0 flex-1">
                  {h.fromPlan} → <span className="font-medium">{h.plan}</span>
                  {h.decisionNote && <span className="text-muted-foreground"> · {h.decisionNote}</span>}
                </span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-medium",
                    h.status === "approved"
                      ? "bg-added/10 text-added"
                      : h.status === "pending"
                        ? "bg-primary/10 text-primary"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {STATUS_LABEL[h.status]}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <ConfirmDialog
        open={confirmFree}
        onOpenChange={setConfirmFree}
        title="Switch to Free?"
        description="The workspace keeps every project, but you can't create more than the Free limit or use paid exports."
        confirmLabel="Switch to Free"
        destructive
        onConfirm={() => void change()}
      />
    </div>
  );
}

// ---------------------------------------------------------------- members

const ROLE_HELP: Record<WorkspaceRole, string> = {
  owner: "Owner",
  editor: "Can edit",
  viewer: "Can view",
};

function MembersTab({ workspace, me }: { workspace: CurrentWorkspace; me: string }) {
  const router = useRouter();
  const [data, setData] = useState<MembersDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ email: string; url?: string; sent: boolean } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "remove" | "leave" | "transfer"; member: MemberDTO } | null>(null);

  const load = useCallback(() => {
    api
      .members(workspace.id)
      .then((m) => {
        setData(m);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't load the members."));
  }, [workspace.id]);
  useEffect(load, [load]);

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.invite(workspace.id, email.trim(), role);
      setLink({ email: r.invite.email, url: r.devUrl, sent: r.sent });
      setEmail("");
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast.success(done);
      load();
    } catch (err) {
      toastError(err);
    }
  };

  const confirmAction = async () => {
    if (!confirm) return;
    const { kind, member } = confirm;
    if (kind === "leave") {
      try {
        await api.removeMember(workspace.id, me);
        // The workspace cookie now names a workspace you left, so the server falls back to your personal one.
        router.replace("/projects");
        router.refresh();
      } catch (err) {
        toastError(err);
      }
      return;
    }
    if (kind === "remove") return run(() => api.removeMember(workspace.id, member.userId), `${member.name || member.email} removed`);
    return run(() => api.transferOwnership(workspace.id, member.userId), `${member.name || member.email} now owns the workspace`).then(() =>
      router.refresh(),
    );
  };

  if (error)
    return (
      <Section title="Members">
        <p className="text-sm text-destructive">{error}</p>
      </Section>
    );
  if (!data) return <Skeleton className="h-64" />;

  const owner = data.role === "owner";
  return (
    <div className="space-y-4">
      {owner && (
        <form onSubmit={(e) => void invite(e)}>
          <Section
            title="Invite people"
            description={
              workspace.personal
                ? "This is your personal workspace. For a team, create a workspace from the Projects page and invite people there."
                : `They'll get an email with a link to join ${workspace.name}. Links expire after 7 days.`
            }
          >
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid min-w-56 flex-1 gap-1.5">
                <Label htmlFor="invite-email">Email</Label>
                <Input
                  id="invite-email"
                  type="email"
                  required
                  maxLength={254}
                  className="h-9"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="invite-role">Role</Label>
                <Select id="invite-role" className="h-9 w-32" value={role} onChange={(e) => setRole(e.target.value as "editor" | "viewer")}>
                  <option value="editor">Can edit</option>
                  <option value="viewer">Can view</option>
                </Select>
              </div>
              <Button type="submit" className="h-9" disabled={busy || !email.trim()}>
                {busy ? <Loader2 className="animate-spin" /> : <UserPlus />} Invite
              </Button>
            </div>
            {link && (
              <div className="mt-3 rounded-lg bg-muted/60 p-3 text-[13px]">
                {link.url ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1">Email is off in development. Send {link.email} this link:</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(link.url!)
                          .then(() => toast.success("Link copied"))
                          .catch(() => toast.error("Couldn't copy to the clipboard"))
                      }
                    >
                      <Copy /> Copy link
                    </Button>
                  </div>
                ) : (
                  <p>{link.sent ? `Invitation sent to ${link.email}.` : `Invitation created for ${link.email}, but email is off.`}</p>
                )}
              </div>
            )}
          </Section>
        </form>
      )}

      <Section title="Members" description={`${data.members.length} in ${workspace.name}`}>
        <ul className="-mx-5 -mb-5 divide-y border-t">
          {data.members.map((m) => {
            const self = m.userId === me;
            return (
              <li key={m.userId} className="group flex items-center gap-3 px-5 py-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {(m.name || m.email).charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">
                    {m.name || m.email} {self && <span className="font-normal text-muted-foreground">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                </div>
                {owner && m.role !== "owner" ? (
                  <Select
                    aria-label={`Role of ${m.name || m.email}`}
                    className="h-8 w-28"
                    value={m.role}
                    onChange={(e) =>
                      void run(
                        () => api.setMemberRole(workspace.id, m.userId, e.target.value as "editor" | "viewer"),
                        "Role changed",
                      )
                    }
                  >
                    <option value="editor">Can edit</option>
                    <option value="viewer">Can view</option>
                  </Select>
                ) : (
                  <span className="text-xs text-muted-foreground">{ROLE_HELP[m.role]}</span>
                )}
                {owner && m.role !== "owner" ? (
                  <Menu
                    label={`Actions for ${m.name || m.email}`}
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name || m.email}`}>
                        <MoreHorizontal />
                      </Button>
                    }
                    items={[
                      ...(workspace.personal
                        ? []
                        : [{ label: "Make owner", icon: <ShieldCheck />, onSelect: () => setConfirm({ kind: "transfer", member: m }) }]),
                      { label: "Remove", destructive: true, onSelect: () => setConfirm({ kind: "remove", member: m }) },
                    ]}
                  />
                ) : self && m.role !== "owner" ? (
                  <Button size="sm" variant="ghost" onClick={() => setConfirm({ kind: "leave", member: m })}>
                    <LogOut /> Leave
                  </Button>
                ) : (
                  <span className="w-7" aria-hidden />
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      {owner && data.invites.length > 0 && (
        <Section title="Pending invitations">
          <ul className="-mx-5 -mb-5 divide-y border-t">
            {data.invites.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                <span className="min-w-0 flex-1 truncate">{i.email}</span>
                <span className="text-xs text-muted-foreground">{ROLE_HELP[i.role]}</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">expires {date(i.expiresAt)}</span>
                <Button size="sm" variant="ghost" onClick={() => void run(() => api.revokeInvite(workspace.id, i.id), "Invitation withdrawn")}>
                  Withdraw
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm?.kind === "leave"
            ? `Leave ${workspace.name}?`
            : confirm?.kind === "transfer"
              ? `Make ${confirm.member.name || confirm.member.email} the owner?`
              : `Remove ${confirm?.member.name || confirm?.member.email}?`
        }
        description={
          confirm?.kind === "leave"
            ? "You'll lose access to its projects until someone invites you again."
            : confirm?.kind === "transfer"
              ? "They'll manage members and the plan. You stay in the workspace as an editor."
              : "They'll lose access to every project in this workspace."
        }
        confirmLabel={confirm?.kind === "leave" ? "Leave" : confirm?.kind === "transfer" ? "Make owner" : "Remove"}
        destructive={confirm?.kind !== "transfer"}
        onConfirm={() => void confirmAction()}
      />
    </div>
  );
}

// ---------------------------------------------------------------- help

const TICKET_STATUS_LABEL = { open: "Waiting for us", answered: "Answered", closed: "Closed" } as const;

function HelpTab() {
  const [tickets, setTickets] = useState<TicketRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<TicketCategory>("question");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [reply, setReply] = useState("");

  useEffect(() => {
    let live = true;
    api
      .tickets()
      .then((r) => live && setTickets(r.tickets))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Couldn't load your requests."));
    return () => {
      live = false;
    };
  }, []);

  const upsert = (t: TicketRecord) => setTickets((ts) => [t, ...(ts ?? []).filter((x) => x.id !== t.id)]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { ticket } = await api.openTicket({ subject: subject.trim(), category, body: body.trim() });
      upsert(ticket);
      setSubject("");
      setBody("");
      toast.success("Request sent", { description: "We'll reply here and by email." });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  const sendReply = async (t: TicketRecord) => {
    setBusy(true);
    try {
      upsert((await api.replyTicket(t.id, reply.trim())).ticket);
      setReply("");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  const close = async (t: TicketRecord) => {
    try {
      upsert((await api.closeTicket(t.id)).ticket);
      toast.success("Request closed");
    } catch (err) {
      toastError(err);
    }
  };
  const current = tickets?.find((t) => t.id === open) ?? null;

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void submit(e)}>
        <Section
          title="Ask for help"
          description="Questions, bugs, plans and payments. We usually reply within a working day."
          footer={
            <Button type="submit" size="sm" disabled={busy || !subject.trim() || !body.trim()}>
              {busy ? <Loader2 className="animate-spin" /> : <MessageSquarePlus />} Send request
            </Button>
          }
        >
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-3">
              <div className="grid min-w-56 flex-1 gap-1.5">
                <Label htmlFor="ticket-subject">Subject</Label>
                <Input id="ticket-subject" className="h-9" maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ticket-category">Topic</Label>
                <Select
                  id="ticket-category"
                  className="h-9 w-48"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TicketCategory)}
                >
                  {TICKET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {TICKET_CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ticket-body">Message</Label>
              <Textarea
                id="ticket-body"
                rows={5}
                maxLength={5000}
                placeholder="What happened, what you expected, and the project name if it's about one."
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>
          </div>
        </Section>
      </form>

      <Section title="Your requests">
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !tickets ? (
          <Skeleton className="h-20" />
        ) : tickets.length === 0 ? (
          <p className="text-sm text-muted-foreground">No requests yet.</p>
        ) : (
          <ul className="-mx-5 -mb-5 divide-y border-t">
            {tickets.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setOpen(t.id)}
                  className="flex w-full items-center gap-3 px-5 py-2.5 text-left text-[13px] hover:bg-muted/40"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{t.subject}</span>
                    <span className="block text-xs text-muted-foreground">
                      {TICKET_CATEGORY_LABEL[t.category as TicketCategory] ?? t.category} · updated {date(t.updatedAt)}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium",
                      t.status === "answered" ? "bg-added/10 text-added" : t.status === "open" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {TICKET_STATUS_LABEL[t.status]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Drawer
        open={current !== null}
        onOpenChange={(o) => !o && setOpen(null)}
        width="w-[min(100vw,520px)]"
        title={current?.subject ?? "Request"}
        description={current ? TICKET_STATUS_LABEL[current.status] : undefined}
        actions={
          current && current.status !== "closed" ? (
            <Button size="sm" variant="ghost" onClick={() => void close(current)}>
              Close request
            </Button>
          ) : undefined
        }
        footer={
          current && (
            <div className="flex w-full items-end gap-2">
              <Textarea
                aria-label="Reply"
                rows={3}
                className="flex-1"
                maxLength={5000}
                placeholder={current.status === "closed" ? "Replying opens the request again." : "Write a reply"}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
              />
              <Button disabled={busy || !reply.trim()} onClick={() => void sendReply(current)}>
                {busy ? <Loader2 className="animate-spin" /> : <Send />} Send
              </Button>
            </div>
          )
        }
      >
        {current && (
          <ol className="space-y-3">
            {current.messages.map((m, i) => (
              <li
                key={i}
                className={cn("rounded-lg p-3 text-[13px]", m.from === "admin" ? "mr-8 bg-primary/5 ring-1 ring-primary/15" : "ml-8 bg-muted/60")}
              >
                <p className="flex justify-between gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{m.from === "admin" ? "Archly support" : "You"}</span>
                  {new Date(m.at).toLocaleString("en-US", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </p>
                <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
              </li>
            ))}
          </ol>
        )}
      </Drawer>
    </div>
  );
}

// ---------------------------------------------------------------- page

export function SettingsPage({
  account: initialAccount,
  workspace,
  tab,
}: {
  account: AccountDTO;
  workspace: CurrentWorkspace;
  tab: SettingsTab;
}) {
  const router = useRouter();
  const dark = useIsDark();
  const [account, setAccount] = useState(initialAccount);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <Link
        href="/projects"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Projects
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {account.email} · {workspace.name}
      </p>
      <div className="mt-6 grid gap-6 md:grid-cols-[180px_1fr]">
        <nav aria-label="Settings" className="flex gap-1 overflow-x-auto md:flex-col">
          {SETTINGS_TABS.map((t) => (
            <button
              key={t}
              type="button"
              aria-current={tab === t ? "page" : undefined}
              onClick={() => router.replace(`/settings?tab=${t}`, { scroll: false })}
              className={cn(
                "flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-[13px] whitespace-nowrap transition-colors [&_svg]:size-4",
                tab === t ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              {TAB[t].icon}
              {TAB[t].label}
            </button>
          ))}
          {account.isAdmin && (
            <Link
              href="/admin"
              className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-[13px] text-muted-foreground hover:bg-muted/60 hover:text-foreground [&_svg]:size-4"
            >
              <ShieldCheck /> Admin
            </Link>
          )}
        </nav>
        <div className="min-w-0">
          {tab === "profile" && <ProfileTab account={account} onChange={setAccount} />}
          {tab === "security" && <SecurityTab email={account.email} />}
          {tab === "plan" && <PlanTab />}
          {tab === "members" && <MembersTab workspace={workspace} me={account.id} />}
          {tab === "help" && <HelpTab />}
        </div>
      </div>
      <Toaster theme={dark ? "dark" : "light"} position="bottom-right" />
    </div>
  );
}
