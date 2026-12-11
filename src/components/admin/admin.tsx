"use client";

import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Gauge,
  Layers,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { toast, Toaster } from "sonner";
import { useIsDark } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/fields";
import { Drawer, Menu } from "@/components/ui/overlays";
import type { MenuItem } from "@/components/ui/overlays";
import { limitLabel, PLAN_IDS, priceLabel } from "@/core/plans";
import type { PlanDef, PlanId, PlanLimits } from "@/core/plans";
import { api } from "@/lib/project-api";
import type { AdminOverview, AdminUpgradeRow, AdminUserRow, AuditRecord, UpgradeDTO } from "@/lib/project-api";
import { toastError } from "@/lib/toast-error";
import { cn } from "@/lib/utils";

/** The admin console: overview, users, plans, upgrade requests and the audit log. */

export const ADMIN_SECTIONS = ["overview", "users", "upgrades", "plans", "audit"] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

const NAV: Record<AdminSection, { label: string; icon: ReactNode }> = {
  overview: { label: "Overview", icon: <Gauge /> },
  users: { label: "Users", icon: <Users /> },
  upgrades: { label: "Upgrade requests", icon: <CreditCard /> },
  plans: { label: "Plans", icon: <Layers /> },
  audit: { label: "Audit log", icon: <ScrollText /> },
};

const date = (ts: number | null | undefined) =>
  ts ? new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
const dateTime = (ts: number) =>
  new Date(ts).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Loads once, and again on reload(). */
function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    load()
      .then((d) => {
        if (!live) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Couldn't load this."));
    return () => {
      live = false;
    };
  }, [load, tick]);
  return { data, error, reload: useCallback(() => setTick((t) => t + 1), []), setData };
}

const Skeleton = ({ className }: { className?: string }) => <div className={cn("animate-pulse rounded-md bg-muted", className)} />;

function Badge({ tone = "muted", children }: { tone?: "muted" | "good" | "warn" | "primary" | "bad"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        tone === "good" && "bg-added/10 text-added",
        tone === "warn" && "bg-modified/10 text-modified",
        tone === "primary" && "bg-primary/10 text-primary",
        tone === "bad" && "bg-destructive/10 text-destructive",
        tone === "muted" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

function ErrorBox({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="surface mt-6 p-5 text-sm">
      <p className="text-destructive">{error}</p>
      <Button size="sm" variant="outline" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------- data table

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
}

function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchText,
  searchLabel = "Search",
  filters,
  rowActions,
  onRowClick,
  empty = "Nothing here yet.",
  pageSize = 25,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  searchText?: (row: T) => string;
  searchLabel?: string;
  filters?: ReactNode;
  rowActions?: (row: T) => (MenuItem | "separator")[];
  onRowClick?: (row: T) => void;
  empty?: string;
  pageSize?: number;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (q && searchText ? rows.filter((r) => searchText(r).toLowerCase().includes(q)) : rows),
    [rows, q, searchText],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * pageSize, (current + 1) * pageSize);

  return (
    <div className="surface mt-5 overflow-hidden">
      {(searchText || filters) && (
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          {searchText && (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                aria-label={searchLabel}
                placeholder={searchLabel}
                className="h-8 pl-8 text-[13px]"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
            </div>
          )}
          {filters}
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {filtered.length} {filtered.length === 1 ? "row" : "rows"}
          </span>
        </div>
      )}
      <div className="max-h-[calc(100dvh-260px)] overflow-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="shadow-[inset_0_-1px_0_var(--border)]">
              {columns.map((c) => (
                <th key={c.header} scope="col" className={cn("h-9 px-3 text-left text-xs font-medium text-muted-foreground whitespace-nowrap", c.className)}>
                  {c.header}
                </th>
              ))}
              {rowActions && (
                <th scope="col" className="w-10">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y">
            {shown.map((row) => (
              <tr
                key={rowKey(row)}
                className={cn("group", onRowClick && "cursor-pointer hover:bg-muted/40")}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((c, i) => (
                  <td key={c.header} className={cn("h-11 px-3 align-middle", c.className)}>
                    {i === 0 && onRowClick ? (
                      <button
                        type="button"
                        className="text-left outline-none focus-visible:underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRowClick(row);
                        }}
                      >
                        {c.cell(row)}
                      </button>
                    ) : (
                      c.cell(row)
                    )}
                  </td>
                ))}
                {rowActions && (
                  <td className="px-1" onClick={(e) => e.stopPropagation()}>
                    <Menu
                      items={rowActions(row)}
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label="Row actions" className="opacity-60 group-hover:opacity-100">
                          <MoreHorizontal />
                        </Button>
                      }
                    />
                  </td>
                )}
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={columns.length + (rowActions ? 1 : 0)} className="h-24 text-center text-muted-foreground">
                  {q ? "No rows match the search." : empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
          Page {current + 1} of {pages}
          <Button variant="ghost" size="icon-sm" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- overview

function Kpi({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <div className="surface p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

/** Daily sign-ups for the last 14 days: one series, so one hue, no legend, a hover readout and a table for screen readers. */
function SignupBars({ data }: { data: AdminOverview["signups"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((n, d) => n + d.count, 0);
  const active = hover !== null ? data[hover] : null;
  const label = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return (
    <section className="surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Sign-ups per day, last 14 days</h2>
        <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
          {active ? `${label(active.day)}: ${active.count}` : `${total} in total`}
        </p>
      </div>
      <div className="relative mt-4 h-28 border-b border-border" aria-hidden onMouseLeave={() => setHover(null)}>
        <div className="flex h-full items-end gap-[2px]">
          {data.map((d, i) => (
            <div key={d.day} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
              <div
                className={cn("w-full rounded-t-[4px] bg-primary transition-opacity", hover !== null && hover !== i && "opacity-40")}
                style={{ height: d.count ? `${Math.max(4, (d.count / max) * 100)}%` : "0%" }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground" aria-hidden>
        <span>{data[0] ? label(data[0].day) : ""}</span>
        <span>{data.at(-1) ? label(data.at(-1)!.day) : ""}</span>
      </div>
      <table className="sr-only">
        <caption>Sign-ups per day</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <th scope="row">{d.day}</th>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function OverviewSection({ go }: { go: (s: AdminSection) => void }) {
  const load = useCallback(() => api.adminOverview().then((r) => r.overview), []);
  const { data, error, reload } = useLoad(load);
  return (
    <>
      <PageHeader
        title="Overview"
        description="How Archly is doing right now."
        actions={
          <Button size="sm" variant="outline" onClick={reload}>
            <RefreshCw /> Refresh
          </Button>
        }
      />
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Users" value={data.users.total.toLocaleString()} detail={`+${data.users.new7d} this week · +${data.users.new30d} in 30 days`} />
            <Kpi
              label="Verified emails"
              value={data.users.total ? `${Math.round((data.users.verified / data.users.total) * 100)}%` : "—"}
              detail={`${data.users.verified} of ${data.users.total} · ${data.users.admins} admin${data.users.admins === 1 ? "" : "s"}`}
            />
            <Kpi label="Projects" value={data.projects.total.toLocaleString()} detail={`${data.projects.updated7d} edited this week`} />
            <Kpi
              label={`AI requests (${data.ai.month})`}
              value={data.ai.requests.toLocaleString()}
              detail={`${data.ai.activeUsers} user${data.ai.activeUsers === 1 ? "" : "s"} used AI this month`}
            />
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-[2fr_1fr]">
            <SignupBars data={data.signups} />
            <section className="surface p-4">
              <h2 className="text-sm font-semibold">Workspaces by plan</h2>
              <ul className="mt-3 space-y-2 text-[13px]">
                {Object.entries(data.workspaces.byPlan).map(([plan, n]) => (
                  <li key={plan} className="flex items-center justify-between">
                    <span className="capitalize">{plan}</span>
                    <span className="tabular-nums text-muted-foreground">{n}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => go("upgrades")}
                className="mt-4 flex w-full items-center justify-between rounded-lg bg-muted/60 px-3 py-2 text-left text-[13px] hover:bg-muted"
              >
                Pending upgrade requests
                <Badge tone={data.upgrades.pending ? "primary" : "muted"}>{data.upgrades.pending}</Badge>
              </button>
            </section>
          </div>
          <section className="surface mt-3">
            <div className="flex items-center justify-between px-4 pt-4">
              <h2 className="text-sm font-semibold">Newest users</h2>
              <Button size="sm" variant="ghost" onClick={() => go("users")}>
                All users
              </Button>
            </div>
            <ul className="mt-2 divide-y border-t text-[13px]">
              {data.recentUsers.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{u.name || u.email}</span> <span className="text-muted-foreground">{u.email}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{date(u.createdAt)}</span>
                </li>
              ))}
              {data.recentUsers.length === 0 && <li className="px-4 py-6 text-center text-muted-foreground">No users yet.</li>}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- users

function UserDrawer({
  user,
  me,
  onClose,
  onSaved,
}: {
  user: AdminUserRow | null;
  me: string;
  onClose: () => void;
  onSaved: (rows: AdminUserRow[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const save = async (patch: { emailVerified?: boolean; isAdmin?: boolean; plan?: PlanId }, done: string) => {
    if (!user) return;
    setBusy(true);
    try {
      onSaved((await api.adminUpdateUser(user.id, patch)).users);
      toast.success(done);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer open={user !== null} onOpenChange={(o) => !o && onClose()} title={user?.name || user?.email || "User"} description={user?.email}>
      {user && (
        <div className="space-y-5 text-[13px]">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            {[
              ["Joined", date(user.createdAt)],
              ["Last sign-in", date(user.lastLoginAt)],
              ["Workspaces", user.workspaces],
              ["Projects", user.projects],
              ["AI requests this month", user.aiRequests],
              ["Status", user.status === "active" ? "Active" : "Suspended"],
            ].map(([k, v]) => (
              <div key={String(k)}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-1.5">
            <Label htmlFor="user-plan">Plan of their personal workspace</Label>
            <Select
              id="user-plan"
              className="h-9"
              value={user.plan}
              disabled={busy || !user.personalWorkspaceId}
              onChange={(e) => void save({ plan: e.target.value as PlanId }, "Plan changed")}
            >
              {PLAN_IDS.map((p) => (
                <option key={p} value={p}>
                  {p[0]!.toUpperCase() + p.slice(1)}
                </option>
              ))}
            </Select>
            <p className="text-xs text-muted-foreground">Applies at once, without payment. Use it for refunds, trials and support.</p>
          </div>
          <div className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <span>Email {user.emailVerified ? "verified" : "not verified"}</span>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void save({ emailVerified: !user.emailVerified }, "Saved")}>
                {user.emailVerified ? "Mark unverified" : "Mark verified"}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>{user.isAdmin ? "Admin" : "Regular user"}</span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || (user.isAdmin && user.id === me)}
                title={user.isAdmin && user.id === me ? "You can't remove your own admin access" : undefined}
                onClick={() => void save({ isAdmin: !user.isAdmin }, user.isAdmin ? "Admin access removed" : "Now an admin")}
              >
                {user.isAdmin ? "Remove admin" : "Make admin"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}

function UsersSection({ me }: { me: string }) {
  const load = useCallback(() => api.adminUsers().then((r) => r.users), []);
  const { data, error, reload, setData } = useLoad(load);
  const [plan, setPlan] = useState<"" | PlanId>("");
  const [kind, setKind] = useState<"" | "unverified" | "admins" | "suspended">("");
  const [open, setOpen] = useState<string | null>(null);

  const rows = (data ?? []).filter(
    (u) =>
      (!plan || u.plan === plan) &&
      (!kind || (kind === "unverified" ? !u.emailVerified : kind === "admins" ? u.isAdmin : u.status === "suspended")),
  );
  const update = async (u: AdminUserRow, patch: { emailVerified?: boolean; isAdmin?: boolean }, done: string) => {
    try {
      setData((await api.adminUpdateUser(u.id, patch)).users);
      toast.success(done);
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <>
      <PageHeader title="Users" description="Everyone with an account. Open a row for details and plan changes." />
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="mt-5 h-96" />
      ) : (
        <DataTable
          rows={rows}
          rowKey={(u) => u.id}
          searchText={(u) => `${u.name} ${u.email}`}
          searchLabel="Search by name or email"
          onRowClick={(u) => setOpen(u.id)}
          filters={
            <>
              <Select aria-label="Plan" className="h-8 w-32 text-[13px]" value={plan} onChange={(e) => setPlan(e.target.value as "" | PlanId)}>
                <option value="">All plans</option>
                {PLAN_IDS.map((p) => (
                  <option key={p} value={p}>
                    {p[0]!.toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Show"
                className="h-8 w-36 text-[13px]"
                value={kind}
                onChange={(e) => setKind(e.target.value as typeof kind)}
              >
                <option value="">Everyone</option>
                <option value="unverified">Not verified</option>
                <option value="admins">Admins</option>
                <option value="suspended">Suspended</option>
              </Select>
            </>
          }
          columns={[
            {
              header: "User",
              cell: (u) => (
                <span className="block min-w-0">
                  <span className="block truncate font-medium">{u.name || "—"}</span>
                  <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                </span>
              ),
            },
            { header: "Plan", cell: (u) => <Badge tone={u.plan === "free" ? "muted" : "primary"}>{u.plan}</Badge> },
            {
              header: "Status",
              cell: (u) => (
                <span className="flex flex-wrap gap-1">
                  {u.status === "suspended" && <Badge tone="bad">Suspended</Badge>}
                  {u.isAdmin && <Badge tone="primary">Admin</Badge>}
                  {u.emailVerified ? <Badge tone="good">Verified</Badge> : <Badge tone="warn">Unverified</Badge>}
                </span>
              ),
            },
            { header: "Projects", cell: (u) => u.projects, className: "text-right tabular-nums" },
            { header: "AI", cell: (u) => u.aiRequests, className: "text-right tabular-nums" },
            { header: "Last sign-in", cell: (u) => date(u.lastLoginAt), className: "hidden whitespace-nowrap text-muted-foreground lg:table-cell" },
            { header: "Joined", cell: (u) => date(u.createdAt), className: "hidden whitespace-nowrap text-muted-foreground md:table-cell" },
          ]}
          rowActions={(u) => [
            { label: "Open", onSelect: () => setOpen(u.id) },
            {
              label: u.emailVerified ? "Mark unverified" : "Mark verified",
              icon: <Check />,
              onSelect: () => void update(u, { emailVerified: !u.emailVerified }, "Saved"),
            },
            {
              label: u.isAdmin ? "Remove admin" : "Make admin",
              icon: <ShieldCheck />,
              disabled: u.isAdmin && u.id === me,
              onSelect: () => void update(u, { isAdmin: !u.isAdmin }, u.isAdmin ? "Admin access removed" : "Now an admin"),
            },
          ]}
        />
      )}
      <UserDrawer user={data?.find((u) => u.id === open) ?? null} me={me} onClose={() => setOpen(null)} onSaved={setData} />
    </>
  );
}

// ---------------------------------------------------------------- upgrade requests

const UPGRADE_TONE: Record<UpgradeDTO["status"], "primary" | "good" | "bad" | "muted"> = {
  pending: "primary",
  approved: "good",
  rejected: "bad",
  cancelled: "muted",
};

function UpgradesSection() {
  const [status, setStatus] = useState<"" | UpgradeDTO["status"]>("pending");
  const load = useCallback(() => api.adminUpgrades(status || undefined).then((r) => r.upgrades), [status]);
  const { data, error, reload } = useLoad(load);
  const [deciding, setDeciding] = useState<{ row: AdminUpgradeRow; approve: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    try {
      await api.adminDecide(deciding.row.id, deciding.approve, note.trim() || undefined);
      toast.success(deciding.approve ? `${deciding.row.workspaceName} is now on ${deciding.row.plan}` : "Request declined");
      setDeciding(null);
      setNote("");
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Upgrade requests"
        description="Until online payment is live, approve a request once the payment is confirmed. Approving switches the plan on."
      />
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="mt-5 h-72" />
      ) : (
        <DataTable
          rows={data}
          rowKey={(r) => r.id}
          searchText={(r) => `${r.workspaceName} ${r.userName} ${r.userEmail} ${r.note}`}
          searchLabel="Search by workspace or person"
          empty={status === "pending" ? "No requests are waiting." : "No requests."}
          filters={
            <Select aria-label="Status" className="h-8 w-36 text-[13px]" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="pending">Waiting</option>
              <option value="approved">Approved</option>
              <option value="rejected">Declined</option>
              <option value="cancelled">Cancelled</option>
              <option value="">All</option>
            </Select>
          }
          columns={[
            {
              header: "Workspace",
              cell: (r) => (
                <span className="block min-w-0">
                  <span className="block truncate font-medium">{r.workspaceName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {r.userName} · {r.userEmail}
                  </span>
                </span>
              ),
            },
            {
              header: "Change",
              cell: (r) => (
                <span className="whitespace-nowrap">
                  {r.fromPlan} → <span className="font-medium">{r.plan}</span>
                </span>
              ),
            },
            { header: "Note", cell: (r) => <span className="line-clamp-2 text-muted-foreground">{r.note || "—"}</span>, className: "hidden max-w-64 md:table-cell" },
            { header: "Requested", cell: (r) => dateTime(r.createdAt), className: "whitespace-nowrap text-muted-foreground" },
            { header: "Status", cell: (r) => <Badge tone={UPGRADE_TONE[r.status]}>{r.status}</Badge> },
          ]}
          rowActions={(r) =>
            r.status === "pending"
              ? [
                  { label: "Approve", icon: <Check />, onSelect: () => setDeciding({ row: r, approve: true }) },
                  { label: "Decline", icon: <X />, destructive: true, onSelect: () => setDeciding({ row: r, approve: false }) },
                ]
              : [{ label: "Already decided", disabled: true, onSelect: () => undefined }]
          }
        />
      )}
      <Drawer
        open={deciding !== null}
        onOpenChange={(o) => !o && setDeciding(null)}
        title={deciding?.approve ? "Approve upgrade" : "Decline upgrade"}
        description={deciding ? `${deciding.row.workspaceName}: ${deciding.row.fromPlan} → ${deciding.row.plan}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeciding(null)}>
              Cancel
            </Button>
            <Button variant={deciding?.approve ? "default" : "destructive"} disabled={busy} onClick={() => void decide()}>
              {busy && <Loader2 className="animate-spin" />} {deciding?.approve ? "Approve and switch plan" : "Decline"}
            </Button>
          </>
        }
      >
        <div className="grid gap-1.5">
          <Label htmlFor="decision-note">Note for the customer (optional)</Label>
          <Textarea
            id="decision-note"
            rows={4}
            maxLength={500}
            placeholder={deciding?.approve ? "e.g. Payment received, invoice INV-104" : "e.g. Payment not received"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Shown in their plan history.</p>
        </div>
      </Drawer>
    </>
  );
}

// ---------------------------------------------------------------- plans

const LIMIT_FIELDS: { key: "projects" | "aiRequestsPerMonth" | "members"; label: string }[] = [
  { key: "projects", label: "Projects per workspace" },
  { key: "aiRequestsPerMonth", label: "AI requests per user per month" },
  { key: "members", label: "Members per workspace" },
];

function PlanEditor({ plan, onClose, onSaved }: { plan: PlanDef | null; onClose: () => void; onSaved: (p: PlanDef) => void }) {
  const [draft, setDraft] = useState<PlanDef | null>(plan);
  const [seen, setSeen] = useState(plan);
  if (seen !== plan) {
    setSeen(plan);
    setDraft(plan);
  }
  const [busy, setBusy] = useState(false);
  const setLimit = <K extends keyof PlanLimits>(k: K, v: PlanLimits[K]) =>
    setDraft((d) => (d ? { ...d, limits: { ...d.limits, [k]: v } } : d));

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const { plan: saved } = await api.adminUpdatePlan(draft.id, {
        name: draft.name,
        tagline: draft.tagline,
        priceMonthly: draft.priceMonthly,
        limits: draft.limits,
        features: draft.features.map((f) => f.trim()).filter(Boolean),
        active: draft.active,
        highlighted: Boolean(draft.highlighted),
      });
      onSaved(saved);
      toast.success(`${saved.name} saved`);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={plan !== null}
      onOpenChange={(o) => !o && onClose()}
      title={plan ? `Edit ${plan.name}` : "Edit plan"}
      description="Changes apply to every workspace on this plan right away."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !draft?.name.trim()} onClick={() => void save()}>
            {busy && <Loader2 className="animate-spin" />} Save plan
          </Button>
        </>
      }
    >
      {draft && (
        <div className="grid gap-4 text-[13px]">
          <div className="grid gap-1.5">
            <Label htmlFor="plan-name">Name</Label>
            <Input id="plan-name" className="h-9" maxLength={40} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="plan-tagline">Tagline</Label>
            <Input id="plan-tagline" className="h-9" maxLength={120} value={draft.tagline} onChange={(e) => setDraft({ ...draft, tagline: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="plan-price">Price per month (₹)</Label>
            <Input
              id="plan-price"
              type="number"
              min={0}
              className="h-9"
              disabled={draft.id === "free"}
              value={draft.priceMonthly}
              onChange={(e) => setDraft({ ...draft, priceMonthly: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            />
            {draft.id === "free" && <p className="text-xs text-muted-foreground">Free stays free: every workspace falls back to it.</p>}
          </div>
          <fieldset className="grid gap-3 rounded-lg border p-3">
            <legend className="px-1 text-xs font-medium text-muted-foreground">Limits</legend>
            {LIMIT_FIELDS.map(({ key, label }) => {
              const value = draft.limits[key];
              return (
                <div key={key} className="grid gap-1.5">
                  <Label htmlFor={`limit-${key}`}>{label}</Label>
                  <div className="flex items-center gap-3">
                    <Input
                      id={`limit-${key}`}
                      type="number"
                      min={0}
                      className="h-8 w-32"
                      disabled={value === null}
                      value={value ?? ""}
                      onChange={(e) => setLimit(key, Math.max(0, Math.round(Number(e.target.value) || 0)))}
                    />
                    <Checkbox label="Unlimited" checked={value === null} onChange={(e) => setLimit(key, e.target.checked ? null : 0)} />
                  </div>
                </div>
              );
            })}
            <Checkbox label="Starter project export" checked={draft.limits.starterExport} onChange={(e) => setLimit("starterExport", e.target.checked)} />
            <Checkbox label="GitHub issues and pull requests" checked={draft.limits.githubIssues} onChange={(e) => setLimit("githubIssues", e.target.checked)} />
          </fieldset>
          <div className="grid gap-1.5">
            <Label htmlFor="plan-features">Pricing bullets, one per line</Label>
            <Textarea
              id="plan-features"
              rows={5}
              value={draft.features.join("\n")}
              onChange={(e) => setDraft({ ...draft, features: e.target.value.split("\n").slice(0, 12) })}
            />
          </div>
          <div className="flex flex-wrap gap-4">
            <Checkbox
              label="Offered to customers"
              checked={draft.active}
              disabled={draft.id === "free"}
              onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
            />
            <Checkbox label="Recommended" checked={Boolean(draft.highlighted)} onChange={(e) => setDraft({ ...draft, highlighted: e.target.checked })} />
          </div>
        </div>
      )}
    </Drawer>
  );
}

function PlansSection() {
  const load = useCallback(() => api.adminPlans().then((r) => r.plans), []);
  const { data, error, reload, setData } = useLoad(load);
  const [editing, setEditing] = useState<PlanDef | null>(null);
  return (
    <>
      <PageHeader title="Plans" description="Prices and limits are read from the database, so changes here apply everywhere." />
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data ? (
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-64" />
          ))}
        </div>
      ) : (
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {data.map((p) => (
            <section key={p.id} className="surface flex flex-col p-4">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-semibold">{p.name}</h2>
                {p.highlighted && <Badge tone="primary">Recommended</Badge>}
                {!p.active && <Badge>Hidden</Badge>}
              </div>
              <p className="mt-1 text-xl font-semibold tracking-tight">
                {priceLabel(p)}
                {p.priceMonthly > 0 && <span className="text-xs font-normal text-muted-foreground"> / month</span>}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{p.tagline}</p>
              <dl className="mt-4 flex-1 space-y-1.5 text-[13px]">
                {LIMIT_FIELDS.map(({ key, label }) => (
                  <div key={key} className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="tabular-nums">{limitLabel(p.limits[key])}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Starter export</dt>
                  <dd>{p.limits.starterExport ? "Yes" : "No"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">GitHub</dt>
                  <dd>{p.limits.githubIssues ? "Yes" : "No"}</dd>
                </div>
              </dl>
              <Button size="sm" variant="outline" className="mt-4" onClick={() => setEditing(p)}>
                Edit
              </Button>
            </section>
          ))}
        </div>
      )}
      <PlanEditor
        plan={editing}
        onClose={() => setEditing(null)}
        onSaved={(saved) => setData((ps) => (ps ?? []).map((p) => (p.id === saved.id ? saved : p)))}
      />
    </>
  );
}

// ---------------------------------------------------------------- audit log

function AuditSection() {
  const load = useCallback(() => api.adminAudit().then((r) => r.entries), []);
  const { data, error, reload } = useLoad(load);
  const [action, setAction] = useState("");
  const actions = useMemo(() => [...new Set((data ?? []).map((e) => e.action))].sort(), [data]);
  const rows = (data ?? []).filter((e) => !action || e.action === action);
  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every account, member, plan and admin change, newest first (last 500)."
        actions={
          <Button size="sm" variant="outline" onClick={reload}>
            <RefreshCw /> Refresh
          </Button>
        }
      />
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="mt-5 h-96" />
      ) : (
        <DataTable<AuditRecord>
          rows={rows}
          rowKey={(e) => e.id}
          searchText={(e) => `${e.actorEmail} ${e.action} ${e.target} ${e.detail ?? ""}`}
          searchLabel="Search the log"
          empty="Nothing has been recorded yet."
          filters={
            <Select aria-label="Action" className="h-8 w-48 text-[13px]" value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">All actions</option>
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          }
          columns={[
            { header: "When", cell: (e) => dateTime(e.createdAt), className: "whitespace-nowrap text-muted-foreground" },
            { header: "Who", cell: (e) => <span className="truncate">{e.actorEmail || "system"}</span> },
            { header: "Action", cell: (e) => <span className="font-mono text-xs">{e.action}</span> },
            { header: "Target", cell: (e) => <span className="font-mono text-xs text-muted-foreground">{e.target}</span>, className: "hidden md:table-cell" },
            { header: "Detail", cell: (e) => <span className="line-clamp-2">{e.detail ?? ""}</span>, className: "hidden lg:table-cell" },
          ]}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- shell

export function AdminConsole({ section, me }: { section: AdminSection; me: { id: string; email: string } }) {
  const router = useRouter();
  const dark = useIsDark();
  const go = (s: AdminSection) => router.replace(s === "overview" ? "/admin" : `/admin?section=${s}`, { scroll: false });
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6 md:grid-cols-[200px_1fr]">
      <aside className="md:sticky md:top-20 md:self-start">
        <Link href="/projects" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Projects
        </Link>
        <p className="mb-2 px-2.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Admin</p>
        <nav aria-label="Admin" className="flex gap-1 overflow-x-auto md:flex-col">
          {ADMIN_SECTIONS.map((s) => (
            <button
              key={s}
              type="button"
              aria-current={section === s ? "page" : undefined}
              onClick={() => go(s)}
              className={cn(
                "flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-[13px] whitespace-nowrap transition-colors [&_svg]:size-4",
                section === s ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              {NAV[s].icon}
              {NAV[s].label}
            </button>
          ))}
        </nav>
        <p className="mt-4 hidden truncate px-2.5 text-xs text-muted-foreground md:block" title={me.email}>
          Signed in as {me.email}
        </p>
      </aside>
      <div className="min-w-0">
        {section === "overview" && <OverviewSection go={go} />}
        {section === "users" && <UsersSection me={me.id} />}
        {section === "upgrades" && <UpgradesSection />}
        {section === "plans" && <PlansSection />}
        {section === "audit" && <AuditSection />}
      </div>
      <Toaster theme={dark ? "dark" : "light"} position="bottom-right" />
    </div>
  );
}
