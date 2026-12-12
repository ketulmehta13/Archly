"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/fields";
import { ConfirmDialog, Drawer } from "@/components/ui/overlays";
import { limitLabel, PAID_PLANS_ENABLED, PLAN_IDS } from "@/core/plans";
import type { PlanId, PlanLimits } from "@/core/plans";
import { api } from "@/lib/project-api";
import type { AdminWorkspaceDetail, AdminWorkspaceRow } from "@/lib/project-api";
import { toastError } from "@/lib/toast-error";
import { Badge, DataTable, date, ErrorBox, PageHeader, Skeleton, useLoad } from "./admin";

/** Admin → Workspaces: search, members and usage, plan, limit overrides, suspend and reactivate. */

const planName = (p: PlanId) => p[0]!.toUpperCase() + p.slice(1);
type NumberLimit = "projects" | "aiRequestsPerMonth" | "members";
const NUMBER_LIMITS: { key: NumberLimit; label: string }[] = [
  { key: "projects", label: "Projects" },
  { key: "aiRequestsPerMonth", label: "AI requests a month (per member)" },
  { key: "members", label: "Members (with open invites)" },
];

/** One limit in the override editor: "plan" (no override), "unlimited", or a number. */
type Draft = Record<NumberLimit, string> & { starterExport: "plan" | "yes" | "no"; githubIssues: "plan" | "yes" | "no" };

const toDraft = (o: Partial<PlanLimits>): Draft => ({
  projects: o.projects === undefined ? "" : o.projects === null ? "unlimited" : String(o.projects),
  aiRequestsPerMonth: o.aiRequestsPerMonth === undefined ? "" : o.aiRequestsPerMonth === null ? "unlimited" : String(o.aiRequestsPerMonth),
  members: o.members === undefined ? "" : o.members === null ? "unlimited" : String(o.members),
  starterExport: o.starterExport === undefined ? "plan" : o.starterExport ? "yes" : "no",
  githubIssues: o.githubIssues === undefined ? "plan" : o.githubIssues ? "yes" : "no",
});

function fromDraft(d: Draft): Partial<PlanLimits> | string {
  const out: Partial<PlanLimits> = {};
  for (const { key, label } of NUMBER_LIMITS) {
    const v = d[key].trim().toLowerCase();
    if (!v) continue;
    if (v === "unlimited") out[key] = null;
    else if (/^\d+$/.test(v) && Number(v) <= 1_000_000) out[key] = Number(v);
    else return `${label}: enter a whole number, "unlimited", or leave it empty for the plan's value.`;
  }
  if (d.starterExport !== "plan") out.starterExport = d.starterExport === "yes";
  if (d.githubIssues !== "plan") out.githubIssues = d.githubIssues === "yes";
  return out;
}

function WorkspaceDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<AdminWorkspaceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(toDraft({}));
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [reason, setReason] = useState("");

  const show = useCallback((d: AdminWorkspaceDetail) => {
    setDetail(d);
    setDraft(toDraft(d.overrides));
  }, []);

  useEffect(() => {
    if (!id) return;
    let live = true;
    setDetail(null);
    setError(null);
    api
      .adminWorkspace(id)
      .then((r) => live && show(r.detail))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Couldn't load the workspace."));
    return () => {
      live = false;
    };
  }, [id, show]);

  const save = async (key: string, patch: Omit<Parameters<typeof api.adminUpdateWorkspace>[0], "id">, done: string) => {
    if (!id) return;
    setBusy(key);
    try {
      show((await api.adminUpdateWorkspace({ id, ...patch })).detail);
      onChanged();
      toast.success(done);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const parsed = fromDraft(draft);
  const w = detail?.workspace;
  return (
    <Drawer
      open={id !== null}
      onOpenChange={(o) => !o && onClose()}
      width="w-[min(100vw,600px)]"
      title={w?.name ?? "Workspace"}
      description={w ? `Owner: ${w.ownerName ? `${w.ownerName} · ` : ""}${w.ownerEmail}${w.personal ? " · personal workspace" : ""}` : undefined}
    >
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !detail || !w ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-6 text-[13px]">
          {w.status === "suspended" && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive">
              Suspended: its projects can't be opened or changed, and share links are off.
            </p>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
            {[
              ["Created", date(w.createdAt)],
              ["Members", w.members],
              ["Projects", w.projects],
              ["AI requests this month", w.aiRequests],
            ].map(([k, v]) => (
              <div key={String(k)}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>

          <section>
            <h3 className="text-xs font-medium text-muted-foreground uppercase">Members</h3>
            <ul className="mt-2 divide-y rounded-lg border">
              {detail.members.map((m) => (
                <li key={m.userId} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium" title={m.email}>
                      {m.name || m.email}
                    </span>
                    {m.name && <span className="block truncate text-xs text-muted-foreground">{m.email}</span>}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">{m.aiRequests} AI this month</span>
                  <Badge tone={m.role === "owner" ? "primary" : "muted"}>{m.role}</Badge>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="text-xs font-medium text-muted-foreground uppercase">Projects</h3>
            {detail.projects.length === 0 ? (
              <p className="mt-2 text-muted-foreground">No projects yet.</p>
            ) : (
              <ul className="mt-2 max-h-48 divide-y overflow-y-auto rounded-lg border">
                {detail.projects.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="min-w-0 flex-1 truncate" title={p.name}>
                      {p.name}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {p.versions} version{p.versions === 1 ? "" : "s"} · {date(p.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="grid gap-1.5">
            <Label htmlFor="ws-plan">Plan</Label>
            <Select
              id="ws-plan"
              className="h-9 max-w-56"
              value={w.plan}
              disabled={busy !== null}
              onChange={(e) => void save("plan", { plan: e.target.value as PlanId }, "Plan changed")}
            >
              {PLAN_IDS.map((p) => (
                <option key={p} value={p}>
                  {planName(p)}
                </option>
              ))}
            </Select>
            <p className="text-xs text-muted-foreground">
              Applies at once, without payment.
              {!PAID_PLANS_ENABLED && " Paid plans are switched off for the demo, so every plan is unlimited unless you override it below."}
            </p>
          </section>

          <section>
            <h3 className="text-xs font-medium text-muted-foreground uppercase">Limits for this workspace</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Leave a field empty to use the plan&apos;s value. Type &quot;unlimited&quot; for no limit. In force now:{" "}
              {limitLabel(detail.limits.projects)} projects, {limitLabel(detail.limits.aiRequestsPerMonth)} AI requests a month,{" "}
              {limitLabel(detail.limits.members)} members, starter export {detail.limits.starterExport ? "on" : "off"}, GitHub issues{" "}
              {detail.limits.githubIssues ? "on" : "off"}.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {NUMBER_LIMITS.map(({ key, label }) => (
                <div key={key} className="grid gap-1.5">
                  <Label htmlFor={`lim-${key}`}>{label}</Label>
                  <Input
                    id={`lim-${key}`}
                    className="h-9"
                    inputMode="numeric"
                    placeholder="Plan's value"
                    value={draft[key]}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                  />
                </div>
              ))}
              {(["starterExport", "githubIssues"] as const).map((key) => (
                <div key={key} className="grid gap-1.5">
                  <Label htmlFor={`lim-${key}`}>{key === "starterExport" ? "Starter project export" : "GitHub issues"}</Label>
                  <Select id={`lim-${key}`} className="h-9" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value as Draft[typeof key] })}>
                    <option value="plan">Plan&apos;s value</option>
                    <option value="yes">Allowed</option>
                    <option value="no">Not allowed</option>
                  </Select>
                </div>
              ))}
            </div>
            {typeof parsed === "string" && <p className="mt-2 text-xs text-destructive">{parsed}</p>}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null || Object.keys(detail.overrides).length === 0}
                onClick={() => void save("limits", { limits: null }, "Back to the plan's limits")}
              >
                Reset to plan
              </Button>
              <Button
                size="sm"
                disabled={busy !== null || typeof parsed === "string"}
                onClick={() => typeof parsed !== "string" && void save("limits", { limits: parsed }, "Limits saved")}
              >
                {busy === "limits" && <Loader2 className="animate-spin" />} Save limits
              </Button>
            </div>
          </section>

          <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <span>
              <span className="font-medium">{w.status === "suspended" ? "Suspended" : "Active"}</span>
              <span className="block text-xs text-muted-foreground">
                {w.status === "suspended" ? "Reactivate to let its members open and edit projects again." : "Suspend to block every project in it, for abuse or non-payment."}
              </span>
            </span>
            {w.status === "suspended" ? (
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void save("status", { status: "active" }, "Workspace reactivated")}>
                {busy === "status" && <Loader2 className="animate-spin" />} Reactivate
              </Button>
            ) : (
              <Button size="sm" variant="destructive" disabled={busy !== null} onClick={() => setSuspendOpen(true)}>
                Suspend…
              </Button>
            )}
          </section>
          <ConfirmDialog
            open={suspendOpen}
            onOpenChange={setSuspendOpen}
            title={`Suspend "${w.name}"?`}
            description={
              <span className="grid gap-2">
                <span>
                  Its {w.members} member{w.members === 1 ? "" : "s"} can no longer open or change its {w.projects} project
                  {w.projects === 1 ? "" : "s"}, and its share links stop working. Nothing is deleted.
                </span>
                <Textarea aria-label="Reason (for the audit log)" rows={2} placeholder="Reason (for the audit log)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
              </span>
            }
            confirmLabel="Suspend"
            destructive
            onConfirm={() => void save("status", { status: "suspended", reason }, "Workspace suspended").then(() => setReason(""))}
          />
        </div>
      )}
    </Drawer>
  );
}

export function WorkspacesSection() {
  const load = useCallback(() => api.adminWorkspaces().then((r) => r.workspaces), []);
  const { data, error, reload } = useLoad(load);
  const [open, setOpen] = useState<string | null>(null);
  const [plan, setPlan] = useState("");
  const [onlySuspended, setOnlySuspended] = useState(false);
  const [onlyTeams, setOnlyTeams] = useState(false);
  const rows = (data ?? []).filter((w) => (!plan || w.plan === plan) && (!onlySuspended || w.status === "suspended") && (!onlyTeams || !w.personal));

  return (
    <>
      <PageHeader
        title="Workspaces"
        description="Every workspace with its owner, members and usage. Open one to change its plan or limits, or to suspend it."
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
        <DataTable<AdminWorkspaceRow>
          rows={rows}
          rowKey={(w) => w.id}
          searchText={(w) => `${w.name} ${w.ownerEmail} ${w.ownerName}`}
          searchLabel="Search by workspace or owner"
          empty="No workspaces match."
          onRowClick={(w) => setOpen(w.id)}
          filters={
            <>
              <Select aria-label="Plan" className="h-8 w-32 text-[13px]" value={plan} onChange={(e) => setPlan(e.target.value)}>
                <option value="">All plans</option>
                {PLAN_IDS.map((p) => (
                  <option key={p} value={p}>
                    {planName(p)}
                  </option>
                ))}
              </Select>
              <Checkbox label="Team workspaces" checked={onlyTeams} onChange={(e) => setOnlyTeams(e.target.checked)} />
              <Checkbox label="Suspended" checked={onlySuspended} onChange={(e) => setOnlySuspended(e.target.checked)} />
            </>
          }
          rowActions={(w) => [
            { label: "Open", onSelect: () => setOpen(w.id) },
            w.status === "suspended"
              ? {
                  label: "Reactivate",
                  onSelect: () =>
                    void api
                      .adminUpdateWorkspace({ id: w.id, status: "active" })
                      .then(() => (toast.success("Workspace reactivated"), reload()))
                      .catch(toastError),
                }
              : { label: "Suspend…", onSelect: () => setOpen(w.id) },
          ]}
          columns={[
            {
              header: "Workspace",
              cell: (w) => (
                <span className="block min-w-0">
                  <span className="block truncate font-medium" title={w.name}>
                    {w.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground" title={w.ownerEmail}>
                    {w.ownerEmail}
                  </span>
                </span>
              ),
            },
            {
              header: "Plan",
              cell: (w) => (
                <span className="inline-flex items-center gap-1.5">
                  {planName(w.plan)}
                  {w.hasOverrides && <Badge tone="warn">custom limits</Badge>}
                </span>
              ),
            },
            { header: "Members", cell: (w) => w.members, className: "text-right tabular-nums" },
            { header: "Projects", cell: (w) => w.projects, className: "text-right tabular-nums" },
            { header: "AI this month", cell: (w) => w.aiRequests, className: "hidden text-right tabular-nums md:table-cell" },
            { header: "Created", cell: (w) => date(w.createdAt), className: "hidden whitespace-nowrap text-muted-foreground lg:table-cell" },
            {
              header: "Status",
              cell: (w) => (w.status === "suspended" ? <Badge tone="bad">Suspended</Badge> : <Badge tone="good">Active</Badge>),
            },
          ]}
        />
      )}
      <WorkspaceDrawer id={open} onClose={() => setOpen(null)} onChanged={reload} />
    </>
  );
}
