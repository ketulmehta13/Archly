"use client";

import {
  Check,
  Copy,
  FileText,
  Gauge,
  LayoutTemplate,
  Lightbulb,
  Loader2,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Shield,
  SquareTerminal,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { createContext, useContext, useState } from "react";
import type { FormEvent } from "react";
import { toast, Toaster } from "sonner";
import { toastError } from "@/lib/toast-error";
import { useIsDark } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/fields";
import { ConfirmDialog, Menu } from "@/components/ui/overlays";
import { ScoreRing } from "@/components/ui/score-ring";
import { MODULE_IDS, MODULE_LABEL } from "@/core/modules/common";
import { PAID_PLANS_ENABLED } from "@/core/plans";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import { DIALECTS } from "@/core/schema/types";
import type { Dialect } from "@/core/schema/types";
import type { ModuleStatus } from "@/core/spec/progress";
import { findTemplate, TEMPLATES, templateStats } from "@/core/templates";
import { nameFromIdea } from "@/lib/naming";
import { api } from "@/lib/project-api";
import type { ProjectSummary, WorkspaceDTO, WorkspaceRole } from "@/lib/project-api";
import { cn } from "@/lib/utils";


function relativeTime(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  // A fixed locale so the server render and the browser agree (no hydration mismatch).
  return new Date(ts).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
}

type Source = "idea" | "template" | "blank";

const SOURCES: { id: Source; label: string; icon: typeof Lightbulb }[] = [
  { id: "idea", label: "From an idea", icon: Lightbulb },
  { id: "template", label: "From a template", icon: LayoutTemplate },
  { id: "blank", label: "Blank", icon: FileText },
];

const IDEA_EXAMPLES = [
  "A booking app for a yoga studio: classes, instructors, memberships and waitlists.",
  "A marketplace where local bakers sell to neighbours, with orders and pickup slots.",
  "An internal tool to track equipment loans across three offices.",
];

/** The "New project" dialog: start from an idea (the AI drafts the requirements), a template or a blank project. */
/** Template ids an admin turned off (Admin → Content); the dashboard hides them. */
const HiddenTemplates = createContext<string[]>([]);

function NewProjectDialog({
  open,
  onOpenChange,
  initialTemplate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTemplate?: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="animate-fade fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content className="animate-in-up fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(94vw,600px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-card p-5 text-card-foreground shadow-float">
          {open && <NewProjectBody initialTemplate={initialTemplate} />}
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close" className="absolute top-3 right-3">
              <X />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function NewProjectBody({ initialTemplate }: { initialTemplate?: string }) {
  const router = useRouter();
  const [source, setSource] = useState<Source>(initialTemplate ? "template" : "idea");
  const [idea, setIdea] = useState("");
  const [name, setName] = useState("");
  const [dialect, setDialect] = useState<Dialect>("postgres");
  const hiddenTemplates = useContext(HiddenTemplates);
  const templates = TEMPLATES.filter((t) => t.id === initialTemplate || !hiddenTemplates.includes(t.id));
  const [template, setTemplate] = useState(initialTemplate ?? templates[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const templateMeta = findTemplate(template);

  const ready = source === "idea" ? idea.trim().length >= 10 : source === "template" ? Boolean(templateMeta) : true;
  const placeholder =
    source === "idea"
      ? idea.trim()
        ? nameFromIdea(idea)
        : "Named from your idea"
      : source === "template"
        ? (templateMeta?.name ?? "")
        : "Untitled project";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    try {
      const fallback = source === "idea" ? nameFromIdea(idea) : source === "template" ? (templateMeta?.name ?? "") : "Untitled project";
      const { project } = await api.createProject({
        name: name.trim() || fallback || "Untitled project",
        dialect,
        ...(source === "template" && templateMeta ? { template: templateMeta.id } : {}),
      });
      router.push(source === "idea" ? `/p/${project.id}?idea=${encodeURIComponent(idea.trim())}` : `/p/${project.id}`);
    } catch (err) {
      toastError(err);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Dialog.Title className="text-base font-semibold">New project</Dialog.Title>
      <Dialog.Description className="mt-1 text-[13px] text-muted-foreground">
        Start from an idea and the AI drafts the requirements, or begin with a ready-made schema.
      </Dialog.Description>

      <div role="radiogroup" aria-label="Start from" className="mt-4 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {SOURCES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={source === s.id}
            onClick={() => setSource(s.id)}
            className={cn(
              "flex h-8 items-center justify-center gap-1.5 rounded-md text-[13px] font-medium transition-colors duration-150 [&_svg]:size-4",
              source === s.id ? "bg-card text-foreground shadow-surface" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <s.icon aria-hidden /> {s.label}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-4">
        {source === "idea" && (
          <div className="grid gap-1.5">
            <Label htmlFor="new-idea">Describe your app</Label>
            <Textarea
              id="new-idea"
              autoFocus
              rows={4}
              maxLength={2000}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="Who it is for, what they do in it, and anything it must handle."
            />
            {!idea.trim() && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {IDEA_EXAMPLES.map((x) => (
                  <button
                    key={x}
                    type="button"
                    onClick={() => setIdea(x)}
                    className="max-w-full truncate rounded-full border px-2.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
                  >
                    {x}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {source === "template" && (
          <ul role="radiogroup" aria-label="Template" className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
            {templates.map((t) => {
              const on = template === t.id;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setTemplate(t.id)}
                    className={cn(
                      "relative h-full w-full rounded-lg border p-3 text-left transition-colors duration-150",
                      on ? "border-primary/60 bg-primary/5 ring-1 ring-primary/40" : "hover:border-foreground/20",
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-[13px] font-medium">
                      {t.name}
                      {on && <Check className="size-3.5 text-primary" aria-hidden />}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{t.summary}</span>
                    <span className="mt-1.5 block font-mono text-[11px] text-muted-foreground">
                      {templateStats(t.id).tables.length} tables
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
          <div className="grid gap-1.5">
            <Label htmlFor="new-name">Project name</Label>
            <Input
              id="new-name"
              autoFocus={source === "blank"}
              maxLength={80}
              placeholder={placeholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-dialect">Database</Label>
            <Select id="new-dialect" value={dialect} onChange={(e) => setDialect(e.target.value as Dialect)}>
              {DIALECTS.map((d) => (
                <option key={d} value={d}>
                  {DIALECT_LABEL[d]}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-end gap-2">
        <Dialog.Close asChild>
          <Button type="button" variant="ghost" disabled={busy}>
            Cancel
          </Button>
        </Dialog.Close>
        <Button type="submit" disabled={busy || !ready}>
          {busy ? <Loader2 className="animate-spin" /> : source === "idea" ? <Lightbulb /> : <Plus />}
          {source === "idea" ? "Create and draft" : "Create project"}
        </Button>
      </div>
    </form>
  );
}

const STATUS_CLASS: Record<ModuleStatus, string> = {
  empty: "bg-foreground/10",
  started: "bg-primary/45",
  done: "bg-primary",
};
const STATUS_LABEL: Record<ModuleStatus, string> = { empty: "not started", started: "in progress", done: "done" };

/** Five segments, one per module, filled as the module progresses. */
function ModuleProgress({ modules }: { modules: ModuleStatus[] }) {
  const done = modules.filter((m) => m === "done").length;
  return (
    <div className="flex items-center gap-2">
      <div className="flex flex-1 gap-1" role="img" aria-label={`${done} of ${MODULE_IDS.length} modules done`}>
        {MODULE_IDS.map((id, i) => {
          const status = modules[i] ?? "empty";
          return (
            <span
              key={id}
              title={`${MODULE_LABEL[id]}: ${STATUS_LABEL[status]}`}
              className={cn("h-1.5 flex-1 rounded-full", STATUS_CLASS[status])}
            />
          );
        })}
      </div>
      <span className="text-[11px] text-muted-foreground tabular-nums">
        {done}/{MODULE_IDS.length}
      </span>
    </div>
  );
}

function ProjectCard({
  project,
  canEdit,
  onRename,
  onDuplicate,
  onDelete,
}: {
  project: ProjectSummary;
  canEdit: boolean;
  onRename: (name: string) => Promise<void>;
  onDuplicate: () => Promise<void>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);
  const [busy, setBusy] = useState(false);
  const health = project.health ?? 0;

  const commitRename = async () => {
    setEditing(false);
    const next = name.trim();
    if (!next || next === project.name) {
      setName(project.name);
      return;
    }
    await onRename(next);
  };

  return (
    <li className="surface relative flex flex-col p-4 transition-shadow duration-150 hover:shadow-float">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <Input
              aria-label="Project name"
              className="relative z-10 h-7 font-medium"
              autoFocus
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void commitRename()}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  setName(project.name);
                  setEditing(false);
                }
              }}
            />
          ) : (
            <Link
              href={`/p/${project.id}`}
              className="block truncate text-[15px] font-semibold after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] hover:text-primary focus-visible:outline-none"
            >
              {project.name}
            </Link>
          )}
          <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{project.pitch || "No pitch yet"}</p>
        </div>
        <div className="relative z-20 flex items-center gap-1">
          <span className="flex items-center gap-1.5 text-xs font-medium tabular-nums" title={`Health ${health}/100`}>
            <ScoreRing score={health} size={22} stroke={2.5} />
            {health}
          </span>
          {canEdit && (
            <Menu
              label={`Actions for ${project.name}`}
              trigger={
                <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${project.name}`} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
                </Button>
              }
              items={[
                { label: "Rename", icon: <Pencil />, onSelect: () => setEditing(true) },
                {
                  label: "Duplicate",
                  icon: <Copy />,
                  onSelect: () => {
                    setBusy(true);
                    void onDuplicate().finally(() => setBusy(false));
                  },
                },
                "separator",
                { label: "Delete", icon: <Trash2 />, destructive: true, onSelect: onDelete },
              ]}
            />
          )}
        </div>
      </div>

      <div className="mt-4">
        <ModuleProgress modules={project.modules ?? []} />
      </div>

      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="font-mono">
          {DIALECT_LABEL[project.dialect]} · {project.tables} table{project.tables === 1 ? "" : "s"}
        </span>
        <span aria-hidden>·</span>
        <span>edited {relativeTime(project.updatedAt)}</span>
      </p>
    </li>
  );
}

const ROLE_LABEL: Record<WorkspaceRole, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };
const NEW_WORKSPACE = "__new__";

/** Switches the current workspace (a cookie on the server), or creates a new one. */
function WorkspaceSwitcher({ workspaces, current }: { workspaces: WorkspaceDTO[]; current: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const go = async (id: string) => {
    if (id === NEW_WORKSPACE) return setAdding(true);
    setBusy(true);
    try {
      await api.switchWorkspace(id);
      router.refresh();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const { workspace } = await api.createWorkspace(name.trim());
      toast.success(`Created "${workspace.name}"`);
      setAdding(false);
      setName("");
      router.refresh();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  if (adding)
    return (
      <form onSubmit={(e) => void create(e)} className="flex items-center gap-2">
        <Input
          aria-label="New workspace name"
          className="h-8 w-52"
          autoFocus
          maxLength={60}
          placeholder="Team or client name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" size="sm" disabled={busy || !name.trim()}>
          Create
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)} disabled={busy}>
          Cancel
        </Button>
      </form>
    );

  return (
    <Select
      aria-label="Workspace"
      className="h-8 w-56 text-[13px]"
      value={current}
      disabled={busy}
      onChange={(e) => void go(e.target.value)}
    >
      {workspaces.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name}
          {w.personal ? "" : ` · ${ROLE_LABEL[w.role]}`}
        </option>
      ))}
      <option value={NEW_WORKSPACE}>+ New workspace…</option>
    </Select>
  );
}

/** Faded sample cards behind the empty dashboard. */
function SkeletonCards() {
  return (
    <div aria-hidden className="grid gap-3 [mask-image:linear-gradient(to_bottom,black_20%,transparent)] select-none sm:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="surface p-4">
          <div className="flex items-center gap-2">
            <span className="h-3 w-2/3 rounded-full bg-foreground/10" />
            <span className="ml-auto size-5 rounded-full border-2 border-primary/30" />
          </div>
          <span className="mt-2 block h-2.5 w-4/5 rounded-full bg-foreground/5" />
          <div className="mt-4 flex gap-1">
            {[0, 1, 2, 3, 4].map((j) => (
              <span key={j} className={cn("h-1.5 flex-1 rounded-full", j <= i + 1 ? "bg-primary/40" : "bg-foreground/10")} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ProjectsDashboard({
  initial,
  userName,
  initialTemplate,
  workspaces = [],
  currentWorkspace = "",
  role = "owner",
  isAdmin = false,
  hiddenTemplates = [],
}: {
  hiddenTemplates?: string[];
  initial: ProjectSummary[];
  userName: string;
  isAdmin?: boolean;
  initialTemplate?: string;
  workspaces?: WorkspaceDTO[];
  currentWorkspace?: string;
  role?: WorkspaceRole;
}) {
  const router = useRouter();
  const dark = useIsDark();
  const [projects, setProjects] = useState(initial);
  const canEdit = role !== "viewer";
  const [creating, setCreating] = useState(canEdit && Boolean(initialTemplate));
  const [query, setQuery] = useState("");
  const [seen, setSeen] = useState(initial);
  // The server re-renders with another workspace's projects after a switch.
  if (seen !== initial) {
    setSeen(initial);
    setProjects(initial);
  }
  const [pendingDelete, setPendingDelete] = useState<ProjectSummary | null>(null);
  const workspaceName = workspaces.find((w) => w.id === currentWorkspace)?.name;
  const q = query.trim().toLowerCase();
  const shown = q ? projects.filter((p) => `${p.name} ${p.pitch ?? ""}`.toLowerCase().includes(q)) : projects;

  const rename = async (p: ProjectSummary, name: string) => {
    setProjects((ps) => ps.map((x) => (x.id === p.id ? { ...x, name } : x)));
    try {
      const { project } = await api.updateProject(p.id, { name });
      setProjects((ps) =>
        ps.map((x) => (x.id === p.id ? { ...x, name: project.name, updatedAt: project.updatedAt } : x)),
      );
    } catch (e) {
      setProjects((ps) => ps.map((x) => (x.id === p.id ? p : x)));
      toastError(e);
    }
  };

  const duplicate = async (p: ProjectSummary) => {
    try {
      const { project } = await api.duplicateProject(p.id);
      setProjects((ps) => [
        {
          ...p,
          id: project.id,
          name: project.name,
          currentVersion: project.currentVersion,
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
        },
        ...ps,
      ]);
      toast.success(`Duplicated "${p.name}"`);
    } catch (e) {
      toastError(e);
    }
  };

  const remove = async (p: ProjectSummary) => {
    setProjects((ps) => ps.filter((x) => x.id !== p.id));
    try {
      await api.deleteProject(p.id);
      toast.success(`Deleted "${p.name}"`);
    } catch (e) {
      setProjects((ps) => [...ps, p].sort((a, b) => b.updatedAt - a.updatedAt));
      toastError(e);
    }
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // The cookie may already be gone; go to sign-in either way.
    }
    router.replace("/login");
    router.refresh();
  };

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {workspaceName ? `${workspaceName} · ` : ""}
            {projects.length} project{projects.length === 1 ? "" : "s"} · signed in as {userName}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {workspaces.length > 0 && <WorkspaceSwitcher workspaces={workspaces} current={currentWorkspace} />}
          {role === "viewer" && <span className="text-xs text-muted-foreground">View only</span>}
          <Menu
            items={[
              { label: "Browse templates", icon: <LayoutTemplate />, onSelect: () => router.push("/templates") },
              { label: "Scratch editor (this browser)", icon: <SquareTerminal />, onSelect: () => router.push("/try") },
              "separator",
              { label: "Settings", icon: <Settings />, onSelect: () => router.push("/settings") },
              { label: PAID_PLANS_ENABLED ? "Plan and usage" : "Usage", icon: <Gauge />, onSelect: () => router.push("/settings?tab=plan") },
              ...(isAdmin ? [{ label: "Admin", icon: <Shield />, onSelect: () => router.push("/admin") }] : []),
              "separator",
              { label: "Sign out", icon: <LogOut />, onSelect: () => void logout() },
            ]}
          />
          {canEdit && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> New project
            </Button>
          )}
        </div>
      </header>

      {projects.length > 6 && (
        <div className="relative mt-6 max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label="Search projects"
            className="h-8 pl-8 text-[13px]"
            placeholder="Search projects"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}

      {projects.length === 0 ? (
        <div className="mx-auto mt-12 flex max-w-2xl flex-col items-center text-center">
          <div className="w-full">
            <SkeletonCards />
          </div>
          <p className="mt-6 text-[15px] font-medium">Turn your first app idea into a blueprint.</p>
          <p className="mt-1 max-w-md text-[13px] text-muted-foreground">
            Describe it and the AI drafts the requirements, then the database, backend, frontend and design.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {canEdit && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> New project
              </Button>
            )}
            <Button variant="outline" onClick={() => router.push("/templates")}>
              Browse templates
            </Button>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <p className="mt-10 text-center text-[13px] text-muted-foreground">No project matches &ldquo;{query}&rdquo;.</p>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              canEdit={canEdit}
              onRename={(name) => rename(p, name)}
              onDuplicate={() => duplicate(p)}
              onDelete={() => setPendingDelete(p)}
            />
          ))}
        </ul>
      )}

      <HiddenTemplates.Provider value={hiddenTemplates}>
        <NewProjectDialog open={creating} onOpenChange={setCreating} initialTemplate={initialTemplate} />
      </HiddenTemplates.Provider>
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={`Delete "${pendingDelete?.name ?? ""}"?`}
        description="The project, its version history and its AI chat are removed permanently."
        confirmLabel="Delete project"
        destructive
        onConfirm={() => {
          if (pendingDelete) void remove(pendingDelete);
          setPendingDelete(null);
        }}
      />
      <Toaster theme={dark ? "dark" : "light"} position="bottom-center" richColors closeButton />
    </div>
  );
}
