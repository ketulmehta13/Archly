"use client";

import { Download, PanelRight, Redo2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/fields";
import { Tooltip } from "@/components/ui/overlays";
import { api } from "@/lib/project-api";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { selectCanRedo, selectCanUndo, useWorkspace } from "@/stores/workspace";
import { AccountArea, SaveStatus } from "./account-area";
import { HealthPill } from "./health/health-panel";
import { CommitInput } from "./inspector/controls";
import { ModuleBar } from "./module-bar";
import { ShareButton } from "./share/share-dialog";

export function ToolButton({
  label,
  shortcut,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string;
  shortcut?: string[];
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip
      content={
        <>
          {label}
          {shortcut && (
            <span className="flex gap-0.5">
              {shortcut.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          )}
        </>
      }
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn("text-muted-foreground hover:text-foreground", pressed && "bg-muted text-foreground")}
      >
        {children}
      </Button>
    </Tooltip>
  );
}

/** The workspace a server project belongs to, for the breadcrumb. */
function useWorkspaceName(projectId: string | null): string {
  const [name, setName] = useState("");
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    api
      .workspaces()
      .then(({ workspaces, current }) => !cancelled && setName(workspaces.find((w) => w.id === current)?.name ?? ""))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  return projectId ? name || "Projects" : "Local draft";
}

/**
 * The editor's single 48px bar: logo and breadcrumb (workspace / project, the
 * name editable in place) on the left, the module stepper in the centre, and
 * status and actions on the right.
 */
export function TopBar({ ready }: { ready: boolean }) {
  const projectId = useWorkspace((s) => s.projectId);
  const projectName = useWorkspace((s) => s.projectName);
  const readOnly = useWorkspace((s) => s.role === "viewer");
  const canUndo = useWorkspace(selectCanUndo);
  const canRedo = useWorkspace(selectCanRedo);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const exportOpen = useUi((s) => s.exportOpen);
  const workspaceName = useWorkspaceName(projectId);
  const ws = useWorkspace.getState;
  const home = projectId ? "/projects" : "/";

  return (
    <header className="relative z-20 flex h-12 shrink-0 items-center gap-3 border-b bg-card/85 px-3 backdrop-blur">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Link href={home} aria-label="Archly home" className="shrink-0 rounded-md p-0.5 transition-colors hover:bg-muted">
          <LogoMark className="size-6" />
        </Link>
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-0.5 text-[13px]">
          <Link
            href={home}
            className="max-w-36 truncate rounded px-1 text-muted-foreground transition-colors hover:text-foreground"
          >
            {workspaceName}
          </Link>
          <span className="text-muted-foreground/40" aria-hidden>
            /
          </span>
          <CommitInput
            aria-label="Project name"
            disabled={readOnly}
            className="h-7 w-44 min-w-0 border-transparent bg-transparent px-1.5 font-medium shadow-none hover:border-input focus:border-input"
            value={projectName}
            onCommit={(name) => ws().setProjectName(name)}
          />
        </nav>
      </div>

      {ready && <ModuleBar />}

      <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
        <SaveStatus />
        {!readOnly && (
          <span className="flex items-center">
            <ToolButton label="Undo" shortcut={["Ctrl", "Z"]} onClick={() => ws().undo()} disabled={!canUndo}>
              <Undo2 />
            </ToolButton>
            <ToolButton label="Redo" shortcut={["Ctrl", "Shift", "Z"]} onClick={() => ws().redo()} disabled={!canRedo}>
              <Redo2 />
            </ToolButton>
          </span>
        )}
        {ready && <HealthPill />}
        <ShareButton />
        <Button
          variant={exportOpen ? "secondary" : "outline"}
          size="sm"
          className="h-8"
          aria-pressed={exportOpen}
          onClick={() => useUi.getState().openExport()}
        >
          <Download /> Export
        </Button>
        <ToolButton
          label={inspectorOpen ? "Close side panel" : "Open side panel"}
          pressed={inspectorOpen}
          onClick={() => useUi.getState().setInspectorOpen(!inspectorOpen)}
        >
          <PanelRight />
        </ToolButton>
        <AccountArea />
        <ThemeToggle />
      </div>
    </header>
  );
}
