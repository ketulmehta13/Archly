"use client";

import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import type { RightTab } from "@/stores/ui";
import { selectHasUnsavedChanges, useWorkspace } from "@/stores/workspace";
import { CodePanel } from "./code/code-panel";
import { hasModuleCode, ModuleCodePanel } from "./code/module-code-panel";
import { CommentsPanel, useCommentCount } from "./comments/comments-panel";
import { HistoryPanel } from "./history/history-panel";
import { InspectorPanel } from "./inspector/inspector-panel";
import { IssuesPanel, useModuleIssues } from "./issues/issues-panel";
import { LintPanel, useLint } from "./lint/lint-panel";

const TABS: { id: RightTab; label: string }[] = [
  { id: "inspect", label: "Inspect" },
  { id: "code", label: "Code" },
  { id: "lint", label: "Lint" },
  { id: "comments", label: "Comments" },
  { id: "history", label: "History" },
];

/** Side panel tabs of the other modules: the module's own review, comments and history. */
const MODULE_TABS: { id: RightTab; label: string }[] = [
  { id: "issues", label: "Issues" },
  { id: "comments", label: "Comments" },
  { id: "history", label: "History" },
];

/** Right-hand panel: inspector, generated code and version history as tabs. */
export function SidePanel() {
  const module = useUi((s) => s.module);
  const chosen = useUi((s) => s.rightTab);
  const setTab = useUi((s) => s.setRightTab);
  const unsaved = useWorkspace(selectHasUnsavedChanges);
  const warnings = useLint().filter((i) => i.severity === "warning").length;
  const projectId = useWorkspace((s) => s.projectId);
  const comments = useCommentCount();
  const moduleIssues = useModuleIssues(module).filter((i) => i.severity !== "info").length;
  // Comments live on the server: the tab only exists for saved projects.
  const all =
    module === "database"
      ? TABS
      : hasModuleCode(module)
        ? [MODULE_TABS[0]!, { id: "code" as const, label: "Code" }, ...MODULE_TABS.slice(1)]
        : MODULE_TABS;
  const tabs = projectId ? all : all.filter((t) => t.id !== "comments");
  // A tab of another module (e.g. Inspect while on Requirements) falls back to the first tab.
  const tab = tabs.some((t) => t.id === chosen) ? chosen : tabs[0]!.id;

  return (
    <div className="flex h-full flex-col">
      <div role="tablist" aria-label="Side panel" className="flex h-11 shrink-0 items-end gap-0.5 overflow-x-auto overflow-y-hidden px-1.5 shadow-[inset_0_-1px_0_var(--border)] [scrollbar-width:thin]">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "relative flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-xs font-medium transition-colors",
              tab === t.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {t.id === "lint" && warnings > 0 && (
              <span
                className="rounded-full bg-modified/15 px-1.5 text-[10px] font-semibold text-modified"
                aria-label={`${warnings} warnings`}
              >
                {warnings}
              </span>
            )}
            {t.id === "issues" && moduleIssues > 0 && (
              <span
                className="rounded-full bg-modified/15 px-1.5 text-[10px] font-semibold text-modified"
                aria-label={`${moduleIssues} warnings`}
              >
                {moduleIssues}
              </span>
            )}
            {t.id === "comments" && comments > 0 && (
              <span className="rounded-full bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">{comments}</span>
            )}
            {t.id === "history" && unsaved && (
              <span className="size-1.5 rounded-full bg-modified" title="Unsaved changes since the last version" />
            )}
          </button>
        ))}
      </div>
      <div role="tabpanel" className={cn("min-h-0 flex-1", tab === "code" ? "overflow-hidden" : "overflow-y-auto")}>
        {tab === "inspect" && <InspectorPanel />}
        {tab === "code" && (module === "database" ? <CodePanel /> : <ModuleCodePanel />)}
        {tab === "lint" && <LintPanel />}
        {tab === "issues" && <IssuesPanel />}
        {tab === "comments" && <CommentsPanel />}
        {tab === "history" && <HistoryPanel />}
      </div>
    </div>
  );
}
