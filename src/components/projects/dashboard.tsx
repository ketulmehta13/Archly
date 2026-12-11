"use client";

import { Copy, Database, Loader2, LogOut, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast, Toaster } from "sonner";
import { useIsDark } from "@/components/theme";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/fields";
import { ConfirmDialog } from "@/components/ui/overlays";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import { DIALECTS } from "@/core/schema/types";
import type { Dialect } from "@/core/schema/types";
import { findTemplate, TEMPLATES } from "@/core/templates";
import { api } from "@/lib/project-api";
import type { ProjectSummary, WorkspaceDTO, WorkspaceRole } from "@/lib/project-api";
import { cn } from "@/lib/utils";

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

function relativeTime(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(ts).toLocaleDateString();
}

function NewProjectForm({ onCancel, initialTemplate }: { onCancel?: () => void; initialTemplate?: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [dialect, setDialect] = useState<Dialect>("postgres");
  const [template, setTemplate] = useState(initialTemplate ?? "");
  const [busy, setBusy] = useState(false);
  const templateMeta = findTemplate(template);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { project } = await api.createProject({
        name: name.trim() || templateMeta?.name || "Untitled schema",
        dialect,
        ...(templateMeta ? { template: templateMeta.id } : {}),
      });
      router.push(`/p/${project.id}`);
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
      <div className="min-w-48 flex-1 space-y-1">
        <Label htmlFor="new-name">Project name</Label>
        <Input
          id="new-name"
          className="h-9"
          autoFocus
          maxLength={80}
          placeholder={templateMeta?.name ?? "Untitled schema"}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="new-dialect">Database</Label>
        <Select id="new-dialect" className="h-9 w-40" value={dialect} onChange={(e) => setDialect(e.target.value as Dialect)}>
          {DIALECTS.map((d) => (
            <option key={d} value={d}>
              {DIALECT_LABEL[d]}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="new-template">Start from</Label>
        <Select id="new-template" className="h-9 w-48" value={template} onChange={(e) => setTemplate(e.target.value)}>
          <option value="">Blank schema</option>
          {TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} template
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" className="h-9" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <Plus />} Create
      </Button>
      {onCancel && (
        <Button variant="ghost" className="h-9" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      )}
    </form>
  );
}

function ProjectCard({
  project,
  onRename,
  onDuplicate,
  onDelete,
}: {
  project: ProjectSummary;
  onRename: (name: string) => Promise<void>;
  onDuplicate: () => Promise<void>;
  onDelete: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);
  const [busy, setBusy] = useState(false);

  const commitRename = async () => {
    setEditing(false);
    const next = name.trim();
    if (!next || next === project.name) {
      setName(project.name);
      return;
    }
    await onRename(next);
  };

  const items: { label: string; icon: typeof Pencil; run: () => unknown; danger?: boolean }[] = [
    { label: "Rename", icon: Pencil, run: () => setEditing(true) },
    {
      label: "Duplicate",
      icon: Copy,
      run: async () => {
        setBusy(true);
        await onDuplicate();
        setBusy(false);
      },
    },
    { label: "Delete", icon: Trash2, run: onDelete, danger: true },
  ];

  return (
    <li className="relative flex flex-col rounded-xl border bg-card p-4 transition-shadow hover:shadow-md">
      {editing ? (
        <Input
          aria-label="Project name"
          className="relative z-10 h-8 font-medium"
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
          className="truncate pr-8 font-medium after:absolute after:inset-0 after:content-[''] hover:text-primary"
        >
          {project.name}
        </Link>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        {DIALECT_LABEL[project.dialect]} · {project.tables} table{project.tables === 1 ? "" : "s"} ·{" "}
        {project.relations} relation{project.relations === 1 ? "" : "s"}
      </p>
      <p className="mt-3 text-xs text-muted-foreground">
        v{project.currentVersion} · edited {relativeTime(project.updatedAt)}
      </p>

      <div className="absolute top-3 right-3 z-20">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Actions for ${project.name}`}
          aria-expanded={menu}
          disabled={busy}
          onClick={() => setMenu((m) => !m)}
        >
          {busy ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
        </Button>
        {menu && (
          <>
            <div className="fixed inset-0" onClick={() => setMenu(false)} aria-hidden />
            <div role="menu" className="absolute right-0 z-10 mt-1 w-40 rounded-lg border bg-card p-1 shadow-lg">
              {items.map((item) => (
                <button
                  key={item.label}
                  role="menuitem"
                  type="button"
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted [&_svg]:size-4",
                    item.danger && "text-destructive",
                  )}
                  onClick={() => {
                    setMenu(false);
                    void item.run();
                  }}
                >
                  <item.icon aria-hidden /> {item.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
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
      toast.error(errorText(e));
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
      toast.error(errorText(err));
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
      className="h-8 w-60 text-sm"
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

export function ProjectsDashboard({
  initial,
  userName,
  initialTemplate,
  workspaces = [],
  currentWorkspace = "",
  role = "owner",
}: {
  initial: ProjectSummary[];
  userName: string;
  initialTemplate?: string;
  workspaces?: WorkspaceDTO[];
  currentWorkspace?: string;
  role?: WorkspaceRole;
}) {
  const router = useRouter();
  const dark = useIsDark();
  const [projects, setProjects] = useState(initial);
  const canEdit = role !== "viewer";
  const [creating, setCreating] = useState(canEdit && (initial.length === 0 || Boolean(initialTemplate)));
  const [seen, setSeen] = useState(initial);
  // The server re-renders with another workspace's projects after a switch.
  if (seen !== initial) {
    setSeen(initial);
    setProjects(initial);
  }
  const [pendingDelete, setPendingDelete] = useState<ProjectSummary | null>(null);

  const rename = async (p: ProjectSummary, name: string) => {
    setProjects((ps) => ps.map((x) => (x.id === p.id ? { ...x, name } : x)));
    try {
      const { project } = await api.updateProject(p.id, { name });
      setProjects((ps) =>
        ps.map((x) => (x.id === p.id ? { ...x, name: project.name, updatedAt: project.updatedAt } : x)),
      );
    } catch (e) {
      setProjects((ps) => ps.map((x) => (x.id === p.id ? p : x)));
      toast.error(errorText(e));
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
      toast.error(errorText(e));
    }
  };

  const remove = async (p: ProjectSummary) => {
    setProjects((ps) => ps.filter((x) => x.id !== p.id));
    try {
      await api.deleteProject(p.id);
      toast.success(`Deleted "${p.name}"`);
    } catch (e) {
      setProjects((ps) => [...ps, p].sort((a, b) => b.updatedAt - a.updatedAt));
      toast.error(errorText(e));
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your projects</h1>
          <p className="mt-1 text-sm text-muted-foreground">Signed in as {userName}</p>
          {workspaces.length > 0 && (
            <div className="mt-3 flex items-center gap-2">
              <WorkspaceSwitcher workspaces={workspaces} current={currentWorkspace} />
              {role === "viewer" && <span className="text-xs text-muted-foreground">View only</span>}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => void logout()}>
            <LogOut /> Sign out
          </Button>
          {!creating && canEdit && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> New project
            </Button>
          )}
        </div>
      </div>

      {creating && (
        <div className="mt-6">
          <NewProjectForm
            initialTemplate={initialTemplate}
            onCancel={projects.length ? () => setCreating(false) : undefined}
          />
        </div>
      )}

      {projects.length === 0 ? (
        <div className="mt-10 flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
          <Database className="size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">No projects yet</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Create one above, or sketch in the{" "}
            <Link href="/try" className="text-primary hover:underline">
              scratch editor
            </Link>{" "}
            and press &ldquo;Save to projects&rdquo;. Not sure where to start?{" "}
            <Link href="/templates" className="text-primary hover:underline">
              Browse templates
            </Link>
            .
          </p>
        </div>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              onRename={(name) => rename(p, name)}
              onDuplicate={() => duplicate(p)}
              onDelete={() => setPendingDelete(p)}
            />
          ))}
        </ul>
      )}

      <p className="mt-8 text-center">
        <Link href="/try" className={buttonVariants({ variant: "link", size: "sm" })}>
          Open the scratch editor (saved in this browser only)
        </Link>
      </p>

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
