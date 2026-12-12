"use client";

import { ArrowDown, ArrowUp, Check, ExternalLink, Loader2, Plus, RefreshCw, Send, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/fields";
import { Drawer } from "@/components/ui/overlays";
import { DESIGN_PRESETS } from "@/core/modules/design/presets";
import { MODULE_IDS, MODULE_LABEL } from "@/core/modules/common";
import { DEFAULT_FAQ, FLAG_IDS, FLAGS, MAX_FAQ_ITEMS, MAX_PROMPT_CHARS, TICKET_CATEGORY_LABEL } from "@/core/site";
import type { FaqItem, SiteSettings, TicketCategory } from "@/core/site";
import { TEMPLATES } from "@/core/templates";
import { api } from "@/lib/project-api";
import type { AdminShareRow, AiLogRow, TicketRecord, TicketStatus } from "@/lib/project-api";
import { toastError } from "@/lib/toast-error";
import { cn } from "@/lib/utils";
import { Badge, DataTable, date, dateTime, ErrorBox, Kpi, PageHeader, Skeleton, useLoad } from "./admin";

/** Admin console, part 2: AI activity and instructions, support, moderation, site content and switches, system. */

function Card({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="surface mt-4">
      <div className="p-5">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
        <div className="mt-4">{children}</div>
      </div>
      {footer && <div className="flex items-center justify-end gap-2 border-t px-5 py-3">{footer}</div>}
    </section>
  );
}

/** Settings are edited as a draft and saved per card. */
function useSettingsDraft() {
  const load = useCallback(() => api.adminSettings().then((r) => r.settings), []);
  const { data, error, reload, setData } = useLoad(load);
  const [busy, setBusy] = useState<string | null>(null);
  const save = async (key: string, patch: Parameters<typeof api.adminUpdateSettings>[0], done = "Saved") => {
    setBusy(key);
    try {
      setData((await api.adminUpdateSettings(patch)).settings);
      toast.success(done);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };
  return { data, error, reload, save, busy };
}

// ---------------------------------------------------------------- AI

const KIND_LABEL: Record<string, string> = { draft: "Database draft", module: "Module draft", ask: "Question", demo: "Scratch editor" };

function PromptsEditor({ settings, onSave, busy }: { settings: SiteSettings; onSave: (prompts: Record<string, string>) => void; busy: boolean }) {
  const [module, setModule] = useState<(typeof MODULE_IDS)[number]>("requirements");
  const [drafts, setDrafts] = useState<Record<string, string>>(settings.prompts);
  const [seen, setSeen] = useState(settings.prompts);
  if (seen !== settings.prompts) {
    setSeen(settings.prompts);
    setDrafts(settings.prompts);
  }
  const value = drafts[module] ?? "";
  const dirty = value !== (settings.prompts[module] ?? "");
  return (
    <Card
      title="Agent instructions"
      description="Added to the end of a module agent's system prompt for every project. Use it for house style or rules (e.g. “always use UUID keys”). Leave empty for the built-in behaviour."
      footer={
        <>
          {dirty && (
            <Button variant="ghost" size="sm" onClick={() => setDrafts({ ...drafts, [module]: settings.prompts[module] ?? "" })}>
              Discard
            </Button>
          )}
          <Button size="sm" disabled={!dirty || busy} onClick={() => onSave({ [module]: value })}>
            {busy && <Loader2 className="animate-spin" />} Save {MODULE_LABEL[module]} instructions
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Module">
        {MODULE_IDS.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={module === m}
            onClick={() => setModule(m)}
            className={cn(
              "h-7 rounded-full border px-3 text-xs transition-colors",
              module === m ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {MODULE_LABEL[m]}
            {settings.prompts[m] && <span className="ml-1 text-primary">•</span>}
          </button>
        ))}
      </div>
      <Label htmlFor="agent-prompt" className="mt-4 block">
        Extra instructions for the {MODULE_LABEL[module]} agent
      </Label>
      <Textarea
        id="agent-prompt"
        rows={8}
        className="mt-1.5 font-mono text-xs"
        maxLength={MAX_PROMPT_CHARS}
        placeholder="e.g. Prefer snake_case names. Every table gets created_at and updated_at."
        value={value}
        onChange={(e) => setDrafts({ ...drafts, [module]: e.target.value })}
      />
      <p className="mt-1 text-right text-[11px] text-muted-foreground tabular-nums">
        {value.length} / {MAX_PROMPT_CHARS}
      </p>
    </Card>
  );
}

export function AiSection() {
  const load = useCallback(() => api.adminAi(), []);
  const { data, error, reload } = useLoad(load);
  const settings = useSettingsDraft();
  const [kind, setKind] = useState("");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const rows = (data?.logs ?? []).filter((l) => (!kind || l.kind === kind) && (!onlyErrors || !l.ok));

  return (
    <>
      <PageHeader
        title="AI"
        description="Every AI call (retries included), the kill switch and each agent's instructions."
        actions={
          <Button size="sm" variant="outline" onClick={reload}>
            <RefreshCw /> Refresh
          </Button>
        }
      />
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="mt-5 h-24" />
      ) : (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi label="Calls, last 24 hours" value={data.stats.last24h.requests.toLocaleString()} />
          <Kpi
            label="Failed, last 24 hours"
            value={data.stats.last24h.errors.toLocaleString()}
            detail={data.stats.last24h.requests ? `${Math.round((data.stats.last24h.errors / data.stats.last24h.requests) * 100)}% of calls` : undefined}
          />
          <Kpi label="Average response" value={data.stats.last24h.avgLatencyMs ? `${(data.stats.last24h.avgLatencyMs / 1000).toFixed(1)} s` : "—"} />
          <Kpi
            label="Tokens this month"
            value={(data.stats.month.inputTokens + data.stats.month.outputTokens).toLocaleString()}
            detail={`${data.stats.month.inputTokens.toLocaleString()} in · ${data.stats.month.outputTokens.toLocaleString()} out`}
          />
        </div>
      )}

      {settings.data && (
        <Card title="AI switches" description="Turn AI off without a deploy, for example during a provider outage or a cost spike.">
          <div className="grid gap-3">
            {(["ai", "demoAi"] as const).map((f) => (
              <label key={f} className="flex items-start gap-3 text-[13px]">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                  checked={settings.data!.flags[f]}
                  disabled={settings.busy !== null}
                  onChange={(e) => void settings.save(f, { flags: { [f]: e.target.checked } }, `${FLAGS[f].label}: ${e.target.checked ? "on" : "off"}`)}
                />
                <span>
                  <span className="font-medium">{FLAGS[f].label}</span>
                  <span className="block text-muted-foreground">{FLAGS[f].description}</span>
                </span>
              </label>
            ))}
          </div>
        </Card>
      )}
      {settings.data && (
        <PromptsEditor
          settings={settings.data}
          busy={settings.busy === "prompts"}
          onSave={(prompts) => void settings.save("prompts", { prompts }, "Instructions saved")}
        />
      )}

      {data && (
        <DataTable<AiLogRow>
          rows={rows}
          rowKey={(l) => l.id}
          searchText={(l) => `${l.userEmail ?? ""} ${l.projectId ?? ""} ${l.error ?? ""} ${l.model}`}
          searchLabel="Search by user, project or error"
          empty="No AI calls yet."
          filters={
            <>
              <Select aria-label="Kind" className="h-8 w-40 text-[13px]" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="">All kinds</option>
                {Object.entries(KIND_LABEL).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
              <Checkbox label="Failures only" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />
            </>
          }
          columns={[
            { header: "When", cell: (l) => dateTime(l.createdAt), className: "whitespace-nowrap text-muted-foreground" },
            { header: "Who", cell: (l) => <span className="truncate">{l.userEmail ?? "anonymous"}</span> },
            {
              header: "Kind",
              cell: (l) => (
                <span className="whitespace-nowrap">
                  {KIND_LABEL[l.kind] ?? l.kind}
                  {l.module && l.kind === "module" && <span className="text-muted-foreground"> · {l.module}</span>}
                </span>
              ),
            },
            { header: "Model", cell: (l) => <span className="font-mono text-xs">{l.model}</span>, className: "hidden lg:table-cell" },
            { header: "Time", cell: (l) => `${(l.latencyMs / 1000).toFixed(1)} s`, className: "text-right tabular-nums" },
            {
              header: "Tokens",
              cell: (l) => (l.inputTokens + l.outputTokens ? (l.inputTokens + l.outputTokens).toLocaleString() : "—"),
              className: "hidden text-right tabular-nums md:table-cell",
            },
            {
              header: "Result",
              cell: (l) =>
                l.ok ? (
                  <Badge tone="good">OK</Badge>
                ) : (
                  <span title={l.error ?? undefined}>
                    <Badge tone="bad">Failed</Badge>
                  </span>
                ),
            },
          ]}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- support

const TICKET_TONE: Record<TicketStatus, "primary" | "good" | "muted"> = { open: "primary", answered: "good", closed: "muted" };

function TicketDrawer({ ticket, onClose, onChanged }: { ticket: TicketRecord | null; onClose: () => void; onChanged: (t: TicketRecord) => void }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!ticket || !reply.trim()) return;
    setBusy(true);
    try {
      onChanged((await api.adminReplyTicket(ticket.id, reply.trim())).ticket);
      setReply("");
      toast.success("Reply sent");
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const status = async (s: TicketStatus) => {
    if (!ticket) return;
    try {
      onChanged((await api.adminTicketStatus(ticket.id, s)).ticket);
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Drawer
      open={ticket !== null}
      onOpenChange={(o) => !o && onClose()}
      width="w-[min(100vw,560px)]"
      title={ticket?.subject ?? "Request"}
      description={ticket ? `${ticket.name} · ${ticket.email} · ${TICKET_CATEGORY_LABEL[ticket.category as TicketCategory] ?? ticket.category}` : undefined}
      actions={
        ticket && (
          <Select aria-label="Status" className="h-8 w-28 text-[13px]" value={ticket.status} onChange={(e) => void status(e.target.value as TicketStatus)}>
            <option value="open">Open</option>
            <option value="answered">Answered</option>
            <option value="closed">Closed</option>
          </Select>
        )
      }
      footer={
        <div className="flex w-full items-end gap-2">
          <Textarea
            aria-label="Reply"
            rows={3}
            className="flex-1"
            placeholder="Write a reply. The customer gets it by email and in Settings → Help."
            maxLength={5000}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <Button disabled={busy || !reply.trim()} onClick={() => void send()}>
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Send
          </Button>
        </div>
      }
    >
      {ticket && (
        <ol className="space-y-3">
          {ticket.messages.map((m, i) => (
            <li
              key={i}
              className={cn("rounded-lg p-3 text-[13px]", m.from === "admin" ? "ml-8 bg-primary/5 ring-1 ring-primary/15" : "mr-8 bg-muted/60")}
            >
              <p className="flex justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{m.authorName}</span>
                {dateTime(m.at)}
              </p>
              <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}

export function SupportSection() {
  const [status, setStatus] = useState<"" | TicketStatus>("open");
  const load = useCallback(() => api.adminTickets(status || undefined).then((r) => r.tickets), [status]);
  const { data, error, reload, setData } = useLoad(load);
  const [open, setOpen] = useState<string | null>(null);
  const ticket = data?.find((t) => t.id === open) ?? null;
  return (
    <>
      <PageHeader title="Support" description="Requests from Settings → Help. Replies are emailed to the customer when email is on." />
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="mt-5 h-72" />
      ) : (
        <DataTable<TicketRecord>
          rows={data}
          rowKey={(t) => t.id}
          onRowClick={(t) => setOpen(t.id)}
          searchText={(t) => `${t.subject} ${t.email} ${t.name}`}
          searchLabel="Search by subject or person"
          empty={status === "open" ? "No open requests. Nice." : "No requests."}
          filters={
            <Select aria-label="Status" className="h-8 w-32 text-[13px]" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="open">Open</option>
              <option value="answered">Answered</option>
              <option value="closed">Closed</option>
              <option value="">All</option>
            </Select>
          }
          columns={[
            {
              header: "Request",
              cell: (t) => (
                <span className="block min-w-0">
                  <span className="block truncate font-medium">{t.subject}</span>
                  <span className="block truncate text-xs text-muted-foreground">{t.email}</span>
                </span>
              ),
            },
            { header: "Category", cell: (t) => TICKET_CATEGORY_LABEL[t.category as TicketCategory] ?? t.category, className: "hidden md:table-cell" },
            { header: "Messages", cell: (t) => t.messages.length, className: "text-right tabular-nums" },
            { header: "Updated", cell: (t) => dateTime(t.updatedAt), className: "whitespace-nowrap text-muted-foreground" },
            { header: "Status", cell: (t) => <Badge tone={TICKET_TONE[t.status]}>{t.status}</Badge> },
          ]}
        />
      )}
      <TicketDrawer
        ticket={ticket}
        onClose={() => setOpen(null)}
        onChanged={(t) => setData((ts) => (ts ?? []).map((x) => (x.id === t.id ? t : x)))}
      />
    </>
  );
}

// ---------------------------------------------------------------- moderation

export function ModerationSection({ goUsers }: { goUsers: () => void }) {
  const load = useCallback(() => api.adminShares().then((r) => r.shares), []);
  const { data, error, reload, setData } = useLoad(load);
  const revoke = async (s: AdminShareRow) => {
    try {
      await api.adminRevokeShare(s.id);
      setData((rows) => (rows ?? []).filter((r) => r.id !== s.id));
      toast.success(`Link to "${s.projectName}" withdrawn`);
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <>
      <PageHeader
        title="Moderation"
        description="Public links anyone can open. Withdraw one that shares something it shouldn't; to stop a person, suspend them in Users."
        actions={
          <Button size="sm" variant="outline" onClick={goUsers}>
            Suspend a user…
          </Button>
        }
      />
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="mt-5 h-72" />
      ) : (
        <DataTable<AdminShareRow>
          rows={data}
          rowKey={(s) => s.id}
          searchText={(s) => `${s.projectName} ${s.ownerEmail}`}
          searchLabel="Search by project or owner"
          empty="No public links."
          columns={[
            { header: "Project", cell: (s) => <span className="font-medium">{s.projectName}</span> },
            { header: "Owner", cell: (s) => s.ownerEmail, className: "text-muted-foreground" },
            { header: "Access", cell: (s) => <Badge>{s.role === "comment" ? "Can comment" : "Can view"}</Badge> },
            { header: "Created", cell: (s) => date(s.createdAt), className: "whitespace-nowrap text-muted-foreground" },
          ]}
          rowActions={(s) => [{ label: "Withdraw link", destructive: true, onSelect: () => void revoke(s) }]}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- site content and switches

function VisibilityList({
  title,
  description,
  items,
  hidden,
  busy,
  onSave,
}: {
  title: string;
  description: string;
  items: { id: string; name: string; detail?: string }[];
  hidden: string[];
  busy: boolean;
  onSave: (hidden: string[]) => void;
}) {
  const [draft, setDraft] = useState(hidden);
  const [seen, setSeen] = useState(hidden);
  if (seen !== hidden) {
    setSeen(hidden);
    setDraft(hidden);
  }
  const dirty = draft.length !== hidden.length || draft.some((h) => !hidden.includes(h));
  return (
    <Card
      title={title}
      description={description}
      footer={
        <Button size="sm" disabled={!dirty || busy} onClick={() => onSave(draft)}>
          {busy && <Loader2 className="animate-spin" />} Save
        </Button>
      }
    >
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map((it) => {
          const shown = !draft.includes(it.id);
          return (
            <li key={it.id}>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[13px] hover:bg-muted/40">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                  checked={shown}
                  onChange={(e) => setDraft((d) => (e.target.checked ? d.filter((x) => x !== it.id) : [...d, it.id]))}
                />
                <span className="min-w-0">
                  <span className="font-medium">{it.name}</span>
                  {it.detail && <span className="block truncate text-xs text-muted-foreground">{it.detail}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function BannerCard({ settings, busy, onSave }: { settings: SiteSettings; busy: boolean; onSave: (s: Pick<SiteSettings, "banner" | "landing">) => void }) {
  const [banner, setBanner] = useState(settings.banner);
  const [landing, setLanding] = useState(settings.landing);
  const [seen, setSeen] = useState(settings);
  if (seen !== settings) {
    setSeen(settings);
    setBanner(settings.banner);
    setLanding(settings.landing);
  }
  return (
    <Card
      title="Site content"
      description="An announcement shown at the top of every page, and the landing page headline. Empty fields keep the built-in copy."
      footer={
        <Button size="sm" disabled={busy} onClick={() => onSave({ banner, landing })}>
          {busy && <Loader2 className="animate-spin" />} Save content
        </Button>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="banner-text">Announcement</Label>
          <Input
            id="banner-text"
            className="h-9"
            maxLength={200}
            placeholder="e.g. Scheduled maintenance on Sunday 10:00–10:30 IST"
            value={banner.text}
            onChange={(e) => setBanner({ ...banner, text: e.target.value })}
          />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid min-w-56 flex-1 gap-1.5">
            <Label htmlFor="banner-href">Link (optional)</Label>
            <Input
              id="banner-href"
              className="h-9"
              maxLength={300}
              placeholder="/templates or https://…"
              value={banner.href}
              onChange={(e) => setBanner({ ...banner, href: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="banner-tone">Style</Label>
            <Select id="banner-tone" className="h-9 w-32" value={banner.tone} onChange={(e) => setBanner({ ...banner, tone: e.target.value as "info" | "warning" })}>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
            </Select>
          </div>
          <Checkbox label="Show it" className="h-9" checked={banner.active} onChange={(e) => setBanner({ ...banner, active: e.target.checked })} />
        </div>
        {banner.active && banner.text.trim() && (
          <div
            className={cn(
              "rounded-lg px-3 py-2 text-center text-[13px]",
              banner.tone === "warning" ? "bg-modified/10 text-foreground" : "bg-primary/10 text-foreground",
            )}
          >
            Preview: {banner.text} {banner.href && <span className="font-medium underline">Learn more</span>}
          </div>
        )}
        <div className="grid gap-1.5 border-t pt-4">
          <Label htmlFor="landing-headline">Landing headline</Label>
          <Input
            id="landing-headline"
            className="h-9"
            maxLength={120}
            placeholder="Archly: the AI app architect"
            value={landing.headline}
            onChange={(e) => setLanding({ ...landing, headline: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="landing-sub">Landing subheadline</Label>
          <Textarea
            id="landing-sub"
            rows={2}
            maxLength={300}
            value={landing.subheadline}
            onChange={(e) => setLanding({ ...landing, subheadline: e.target.value })}
          />
        </div>
      </div>
    </Card>
  );
}

function FaqCard({ faq, busy, onSave }: { faq: FaqItem[]; busy: boolean; onSave: (faq: FaqItem[]) => void }) {
  const [draft, setDraft] = useState(faq);
  const [seen, setSeen] = useState(faq);
  if (seen !== faq) {
    setSeen(faq);
    setDraft(faq);
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(faq);
  const invalid = draft.some((f) => !f.q.trim() || !f.a.trim());
  const set = (i: number, patch: Partial<FaqItem>) => setDraft((d) => d.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, by: -1 | 1) =>
    setDraft((d) => {
      const next = [...d];
      const [item] = next.splice(i, 1);
      next.splice(i + by, 0, item!);
      return next;
    });
  return (
    <Card
      title="Landing FAQ"
      description="The questions and answers at the bottom of the landing page, in this order. Remove them all to hide the section."
      footer={
        <>
          {invalid && <span className="mr-auto text-xs text-destructive">Every entry needs a question and an answer.</span>}
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDraft(DEFAULT_FAQ)}>
            Use built-in FAQ
          </Button>
          {dirty && (
            <Button variant="ghost" size="sm" onClick={() => setDraft(faq)}>
              Discard
            </Button>
          )}
          <Button size="sm" disabled={!dirty || invalid || busy} onClick={() => onSave(draft.map((f) => ({ q: f.q.trim(), a: f.a.trim() })))}>
            {busy && <Loader2 className="animate-spin" />} Save FAQ
          </Button>
        </>
      }
    >
      <ol className="grid gap-3">
        {draft.map((f, i) => (
          <li key={i} className="rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground tabular-nums">Question {i + 1}</span>
              <span className="flex gap-1">
                <Button variant="ghost" size="icon-sm" aria-label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move question ${i + 1} down`}
                  disabled={i === draft.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Remove question ${i + 1}`} onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </span>
            </div>
            <Label htmlFor={`faq-q-${i}`} className="sr-only">
              Question {i + 1}
            </Label>
            <Input
              id={`faq-q-${i}`}
              className="mt-2 h-9 font-medium"
              maxLength={200}
              placeholder="Question"
              value={f.q}
              onChange={(e) => set(i, { q: e.target.value })}
            />
            <Label htmlFor={`faq-a-${i}`} className="sr-only">
              Answer {i + 1}
            </Label>
            <Textarea
              id={`faq-a-${i}`}
              rows={3}
              className="mt-2"
              maxLength={1500}
              placeholder="Answer"
              value={f.a}
              onChange={(e) => set(i, { a: e.target.value })}
            />
          </li>
        ))}
      </ol>
      {draft.length === 0 && <p className="text-[13px] text-muted-foreground">No questions: the FAQ section is hidden on the landing page.</p>}
      <Button variant="outline" size="sm" className="mt-3" disabled={draft.length >= MAX_FAQ_ITEMS} onClick={() => setDraft((d) => [...d, { q: "", a: "" }])}>
        <Plus /> Add question
      </Button>
    </Card>
  );
}

export function ContentSection() {
  const settings = useSettingsDraft();
  const templates = useMemo(() => TEMPLATES.map((t) => ({ id: t.id, name: t.name, detail: t.summary })), []);
  const presets = useMemo(() => DESIGN_PRESETS.map((p) => ({ id: p.id, name: p.name, detail: p.description })), []);
  const s = settings.data;
  return (
    <>
      <PageHeader
        title="Content and switches"
        description="Feature switches, the announcement banner, landing copy and FAQ, and which templates and design presets are offered. Landing page pricing comes from Plans."
      />
      {settings.error ? (
        <ErrorBox error={settings.error} onRetry={settings.reload} />
      ) : !s ? (
        <Skeleton className="mt-5 h-96" />
      ) : (
        <>
          <Card title="Feature switches" description="Take effect within a few seconds, without a deploy.">
            <ul className="divide-y">
              {FLAG_IDS.map((f) => (
                <li key={f} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <span className="text-[13px]">
                    <span className="font-medium">{FLAGS[f].label}</span>
                    <span className="block text-muted-foreground">{FLAGS[f].description}</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={s.flags[f]}
                    aria-label={FLAGS[f].label}
                    disabled={settings.busy !== null}
                    onClick={() => void settings.save(f, { flags: { [f]: !s.flags[f] } }, `${FLAGS[f].label}: ${s.flags[f] ? "off" : "on"}`)}
                    className={cn(
                      "relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-60",
                      s.flags[f] ? "bg-primary" : "bg-muted-foreground/30",
                    )}
                  >
                    <span
                      className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform", s.flags[f] ? "translate-x-4" : "translate-x-0.5")}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <BannerCard settings={s} busy={settings.busy === "content"} onSave={(c) => void settings.save("content", c, "Content saved")} />
          <FaqCard faq={s.faq} busy={settings.busy === "faq"} onSave={(faq) => void settings.save("faq", { faq }, "FAQ saved")} />
          <VisibilityList
            title="Templates"
            description="Unticked templates disappear from the landing page, the gallery and New project."
            items={templates}
            hidden={s.hiddenTemplates}
            busy={settings.busy === "templates"}
            onSave={(hiddenTemplates) => void settings.save("templates", { hiddenTemplates }, "Templates saved")}
          />
          <VisibilityList
            title="Design presets"
            description="Unticked presets disappear from the Design module. Projects already using one keep it."
            items={presets}
            hidden={s.hiddenPresets}
            busy={settings.busy === "presets"}
            onSave={(hiddenPresets) => void settings.save("presets", { hiddenPresets }, "Presets saved")}
          />
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- system

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y text-[13px]">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 py-2 first:pt-0 last:pb-0">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 truncate text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const yes = (ok: boolean, text: string) => (
  <span className="inline-flex items-center gap-1">
    {ok ? <Check className="size-3.5 text-added" aria-hidden /> : null}
    {text}
  </span>
);

export function SystemSection() {
  const load = useCallback(() => api.adminSystem().then((r) => r.system), []);
  const { data, error, reload } = useLoad(load);
  const uptime = (s: number) => (s >= 86400 ? `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h` : s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)} min`);
  return (
    <>
      <PageHeader
        title="System"
        description="How this deployment is configured. Secrets are never shown."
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
        <div className="grid gap-x-4 lg:grid-cols-2">
          <Card title="Services">
            <Facts
              rows={[
                ["Database", data.store],
                ["AI provider", `${data.ai.provider} · ${data.ai.model}`],
                ["AI status", data.ai.note],
                ["AI daily cap (all users)", data.ai.dailyCap.toLocaleString()],
                ["Email", yes(data.email.enabled, data.email.enabled ? `On, from ${data.email.from}` : "Off: links are shown on screen in development")],
                ["Payments", yes(data.payments.configured, data.payments.configured ? "Razorpay keys set" : "Manual approval (no Razorpay keys)")],
              ]}
            />
          </Card>
          <Card title="Runtime">
            <Facts
              rows={[
                ["Environment", data.runtime.environment],
                ["Region", data.runtime.region],
                ["Commit", <span key="c" className="font-mono">{data.runtime.commit}</span>],
                ["Node.js", data.runtime.node],
                ["Uptime of this instance", uptime(data.runtime.uptimeSeconds)],
                [
                  "Public URL",
                  data.runtime.baseUrl ? (
                    <a key="u" href={data.runtime.baseUrl} className="inline-flex items-center gap-1 text-primary hover:underline">
                      {data.runtime.baseUrl} <ExternalLink className="size-3" aria-hidden />
                    </a>
                  ) : (
                    "from the request"
                  ),
                ],
              ]}
            />
          </Card>
          <Card title="Records" description="Rows in each collection.">
            <Facts rows={Object.entries(data.collections).map(([k, n]) => [k, n.toLocaleString()] as [string, ReactNode])} />
          </Card>
        </div>
      )}
    </>
  );
}
