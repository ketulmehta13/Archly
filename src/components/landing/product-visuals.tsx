import {
  ArrowRight,
  Brush,
  Database,
  Download,
  FileCode2,
  LayoutPanelTop,
  Lightbulb,
  ListChecks,
  Server,
  Sparkles,
} from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

/**
 * Static product visuals for the landing page: the module flow (idea →
 * modules → export) and an editor "screenshot" drawn with the same tokens as
 * the real editor, so it stays sharp and follows light and dark mode.
 */

const FLOW = [
  { icon: ListChecks, label: "Requirements", detail: "features · roles · stories" },
  { icon: Database, label: "Database", detail: "tables · relations" },
  { icon: Server, label: "Backend", detail: "endpoints · permissions" },
  { icon: LayoutPanelTop, label: "Frontend", detail: "pages · routes" },
  { icon: Brush, label: "Design", detail: "colours · type" },
];

function FlowNode({ icon, title, detail, tone }: { icon: ReactNode; title: string; detail: string; tone?: "primary" }) {
  return (
    <div
      className={cn(
        "surface flex min-w-0 items-center gap-2.5 px-3 py-2.5",
        tone === "primary" && "border-primary/40 ring-1 ring-primary/20",
      )}
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4",
          tone === "primary" ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 text-left">
        <span className="block truncate text-[13px] font-semibold">{title}</span>
        <span className="block truncate text-[11px] text-muted-foreground">{detail}</span>
      </span>
    </div>
  );
}

/** Idea → the five modules → export, as one row (a column on small screens). */
export function ModuleFlow() {
  return (
    <div className="grid items-center gap-3 lg:grid-cols-[minmax(0,13rem)_auto_minmax(0,1fr)_auto_minmax(0,13rem)]">
      <FlowNode icon={<Lightbulb />} title="Your idea" detail="“A booking app for a yoga studio…”" />
      <ArrowRight className="mx-auto size-4 rotate-90 text-muted-foreground lg:rotate-0" aria-hidden />
      <ol className="grid gap-2 sm:grid-cols-5">
        {FLOW.map((m, i) => (
          <li key={m.label} className="surface flex flex-col items-center gap-1.5 px-2 py-3 text-center">
            <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary [&_svg]:size-4">
              <m.icon aria-hidden />
            </span>
            <span className="text-[12px] font-semibold">
              <span className="text-muted-foreground tabular-nums">{i + 1}.</span> {m.label}
            </span>
            <span className="text-[11px] leading-tight text-muted-foreground">{m.detail}</span>
          </li>
        ))}
      </ol>
      <ArrowRight className="mx-auto size-4 rotate-90 text-muted-foreground lg:rotate-0" aria-hidden />
      <FlowNode icon={<Download />} title="Export" detail="starter repo · spec · issues" tone="primary" />
    </div>
  );
}

const METHOD = {
  GET: "bg-method-get/10 text-method-get",
  POST: "bg-method-post/10 text-method-post",
  PATCH: "bg-method-patch/10 text-method-patch",
  DELETE: "bg-method-delete/10 text-method-delete",
} as const;

const ROWS: { group?: string; method?: keyof typeof METHOD; path?: string; summary?: string; roles?: string; tone?: "added" | "modified" }[] = [
  { group: "/classes" },
  { method: "GET", path: "/api/classes", summary: "List classes", roles: "member, instructor" },
  { method: "POST", path: "/api/classes", summary: "Create a class", roles: "instructor" },
  { method: "PATCH", path: "/api/classes/:id", summary: "Update a class", roles: "instructor" },
  { group: "/bookings" },
  { method: "GET", path: "/api/bookings", summary: "My bookings", roles: "member" },
  { method: "POST", path: "/api/bookings", summary: "Book a spot", roles: "member", tone: "added" },
  { method: "DELETE", path: "/api/bookings/:id", summary: "Cancel a booking", roles: "member", tone: "added" },
  { method: "POST", path: "/api/waitlist", summary: "Join the waitlist", roles: "member", tone: "modified" },
];

const STEPS = [
  { label: "Requirements", dot: "bg-primary" },
  { label: "Database", dot: "bg-primary" },
  { label: "Backend", dot: "bg-primary/45", active: true, issues: 1 },
  { label: "Frontend", dot: "bg-foreground/15" },
  { label: "Design", dot: "bg-foreground/15" },
  { label: "Export", dot: "bg-foreground/15" },
];

/** A faithful, static picture of the editor on the Backend step with a draft under review. */
export function EditorShot() {
  return (
    <figure
      aria-label="The Archly editor: the Backend step with an AI draft under review"
      className="overflow-hidden rounded-xl border bg-background shadow-float"
    >
      {/* Top bar */}
      <div className="flex h-11 items-center gap-3 border-b bg-card/80 px-3">
        <Logo className="shrink-0" />
        <span className="hidden truncate text-[12px] text-muted-foreground md:inline">
          Studio / <span className="text-foreground">Yoga bookings</span>
        </span>
        <div className="mx-auto hidden items-center gap-0.5 rounded-full border bg-muted/50 p-0.5 lg:flex">
          {STEPS.map((s) => (
            <span
              key={s.label}
              className={cn(
                "flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium",
                s.active ? "bg-card text-foreground shadow-surface" : "text-muted-foreground",
              )}
            >
              <span className={cn("size-1.5 rounded-full", s.dot)} />
              {s.label}
              {s.issues ? <span className="text-modified tabular-nums">{s.issues}</span> : null}
            </span>
          ))}
        </div>
        <span className="ml-auto flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium lg:ml-0">
          <svg width="14" height="14" viewBox="0 0 14 14" className="-rotate-90 text-primary" aria-hidden>
            <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth="2" />
            <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="34.6" strokeDashoffset="8" />
          </svg>
          Health 78
        </span>
        <span className="hidden h-6 items-center rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground sm:flex">
          Export
        </span>
      </div>

      {/* Module page */}
      <div className="relative bg-[radial-gradient(var(--canvas-dot)_1px,transparent_1px)] [background-size:20px_20px] px-4 pt-5 pb-20 sm:px-10">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold">Backend</p>
              <p className="text-[11px] text-muted-foreground">9 endpoints · 3 resources</p>
            </div>
            <span className="hidden h-7 items-center gap-1 rounded-md border px-2 text-[11px] text-muted-foreground sm:flex">
              <FileCode2 className="size-3.5" aria-hidden /> Next.js · Email + password
            </span>
            <span className="flex h-7 items-center rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground">
              Generate endpoints
            </span>
          </div>
          <ul className="surface mt-3 divide-y overflow-hidden text-left">
            {ROWS.map((r, i) =>
              r.group ? (
                <li key={i} className="bg-muted/40 px-3 py-1 font-mono text-[10px] font-medium text-muted-foreground">
                  {r.group}
                </li>
              ) : (
                <li
                  key={i}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2 text-[12px]",
                    r.tone === "added" && "bg-added/10 shadow-[inset_2px_0_0_var(--added)]",
                    r.tone === "modified" && "bg-modified/10 shadow-[inset_2px_0_0_var(--modified)]",
                  )}
                >
                  <span className={cn("w-12 shrink-0 rounded py-0.5 text-center font-mono text-[10px] font-semibold", METHOD[r.method!])}>
                    {r.method}
                  </span>
                  <span className="shrink-0 font-mono">{r.path}</span>
                  <span className="hidden min-w-0 flex-1 truncate text-muted-foreground sm:block">{r.summary}</span>
                  <span className="ml-auto hidden text-[11px] text-muted-foreground md:inline">{r.roles}</span>
                </li>
              ),
            )}
          </ul>
        </div>

        {/* Review bar + command pill */}
        <div className="absolute inset-x-0 bottom-3 flex flex-col items-center gap-2 px-4">
          <div className="surface-float flex items-center gap-3 rounded-full px-3 py-1.5 text-[11px]">
            <span className="font-medium">3 changes</span>
            <span className="text-added">+2</span>
            <span className="text-modified">~1</span>
            <span className="hidden text-muted-foreground sm:inline">Review each</span>
            <span className="text-muted-foreground">Reject</span>
            <span className="rounded-full bg-primary px-2.5 py-0.5 font-medium text-primary-foreground">Accept all</span>
          </div>
          <div className="surface-float flex w-full max-w-sm items-center gap-2 rounded-full px-3 py-1.5 text-[11px] text-muted-foreground">
            <Sparkles className="size-3.5 text-primary" aria-hidden />
            <span className="flex-1 truncate">Ask Archly to change this module…</span>
            <span className="rounded border px-1 font-mono text-[10px]">Ctrl K</span>
          </div>
        </div>
      </div>
    </figure>
  );
}
