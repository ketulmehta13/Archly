"use client";

import { AlertTriangle, CheckCircle2, Info, Sparkles, Wand2 } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { LINT_RULES, lintSchema, safeFixOps } from "@/core/lint";
import type { LintIssue } from "@/core/lint";
import { runOps } from "@/lib/run-ops";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

/** Lint results for the whole schema, recomputed as you edit. */
export function useLint(): LintIssue[] {
  const schema = useWorkspace((s) => s.schema);
  return useMemo(() => lintSchema(schema), [schema]);
}

function IssueRow({ issue, busy }: { issue: LintIssue; busy: boolean }) {
  const select = useWorkspace((s) => s.select);
  const table = useWorkspace((s) => s.schema.tables.find((t) => t.id === issue.tableId));
  const warning = issue.severity === "warning";

  const askAi = () => {
    useUi.getState().setChatMode("draft");
    void useChat.getState().send(issue.aiPrompt);
  };

  return (
    <li className="rounded-lg border bg-card p-3">
      <div className="flex gap-2">
        {warning ? (
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-modified" aria-label="Warning" />
        ) : (
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Suggestion" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {LINT_RULES[issue.rule].title}
          </p>
          <p className="mt-0.5 text-sm font-medium break-words">{issue.message}</p>
          <p className="mt-1 text-xs text-muted-foreground">{issue.detail}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {table && (
              <button
                type="button"
                onClick={() =>
                  select({ kind: "table", id: table.id, ...(issue.columnId ? { columnId: issue.columnId } : {}) })
                }
                className="rounded-md border px-1.5 py-0.5 font-mono text-[11px] hover:border-primary hover:text-primary"
              >
                {table.name}
              </button>
            )}
            {issue.fix && (
              <Button size="sm" variant="outline" onClick={() => runOps(issue.fix!.ops, issue.fix!.label)}>
                <Wand2 /> {issue.fix.label}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={askAi}>
              <Sparkles /> Fix with AI
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}

export function LintPanel() {
  const issues = useLint();
  const busy = useChat((s) => s.sending);
  const tables = useWorkspace((s) => s.schema.tables.length);
  const fixes = useMemo(() => safeFixOps(issues), [issues]);
  const warnings = issues.filter((i) => i.severity === "warning").length;
  const infos = issues.length - warnings;

  if (tables === 0)
    return <p className="p-4 text-sm text-muted-foreground">Add some tables and the linter will review them here.</p>;

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Schema review</h2>
          <p className={cn("text-xs", issues.length ? "text-muted-foreground" : "text-added")}>
            {issues.length === 0
              ? "No issues found."
              : `${warnings} warning${warnings === 1 ? "" : "s"} · ${infos} suggestion${infos === 1 ? "" : "s"}`}
          </p>
        </div>
        {fixes.length > 0 && (
          <Button size="sm" onClick={() => runOps(fixes, "Apply safe lint fixes")}>
            <Wand2 /> Fix {fixes.length} safe issue{fixes.length === 1 ? "" : "s"}
          </Button>
        )}
      </div>

      {issues.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed px-4 py-8 text-center">
          <CheckCircle2 className="size-6 text-added" aria-hidden />
          <p className="mt-2 text-sm font-medium">Looks good</p>
          <p className="mt-1 text-xs text-muted-foreground">Keys, indexes, naming and normalization all check out.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {issues.map((i) => (
            <IssueRow key={i.id} issue={i} busy={busy} />
          ))}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">
        Safe fixes (indexes, timestamps) apply as one undoable step. “Fix with AI” sends a precise request to the chat so
        you can review the draft first.
      </p>
    </div>
  );
}
