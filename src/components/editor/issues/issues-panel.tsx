"use client";

import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, Info, Sparkles, Wand2 } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { MODULE_LABEL } from "@/core/modules/common";
import type { ModuleId } from "@/core/modules/common";
import { validateModule } from "@/core/modules/validators";
import type { SpecIssue } from "@/core/spec/issues";
import { joinSpec } from "@/core/spec/types";
import { runOps } from "@/lib/run-ops";
import { PRIMARY_LABEL } from "@/lib/module-copy";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

/** The current module's validator results, recomputed as you edit. */
export function useModuleIssues(module: ModuleId): SpecIssue[] {
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  return useMemo(() => validateModule(module, joinSpec(schema, extras)), [module, schema, extras]);
}

const ICON = {
  error: <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Error" />,
  warning: <AlertTriangle className="mt-0.5 size-4 shrink-0 text-modified" aria-label="Warning" />,
  info: <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Suggestion" />,
};

export function IssueCard({ issue, busy, readOnly }: { issue: SpecIssue; busy: boolean; readOnly: boolean }) {
  const askAi = () => {
    if (!issue.aiPrompt) return;
    useUi.getState().setModule(issue.module);
    useUi.getState().setChatMode("draft");
    void useChat.getState().send(issue.aiPrompt);
  };
  // Fixed by the page's main action: link to it rather than repeat it here.
  const primary = issue.primary ? PRIMARY_LABEL[issue.module] : undefined;
  return (
    <li className="rounded-lg border bg-card p-3">
      <div className="flex gap-2">
        {ICON[issue.severity]}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{issue.title}</p>
          <p className="mt-0.5 text-sm break-words">{issue.message}</p>
          {!readOnly && primary && (
            <button
              type="button"
              onClick={() => useUi.getState().requestPrimary()}
              className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              {primary} <ArrowRight className="size-3.5" aria-hidden />
            </button>
          )}
          {!readOnly && !primary && (issue.fix || issue.aiPrompt) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {issue.fix && (
                <Button size="sm" variant="outline" onClick={() => runOps(issue.fix!.ops, issue.fix!.label)}>
                  <Wand2 /> {issue.fix.label}
                </Button>
              )}
              {issue.aiPrompt && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={askAi}>
                  <Sparkles /> Fix with AI
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

export function IssuesPanel() {
  const module = useUi((s) => s.module);
  const issues = useModuleIssues(module);
  const busy = useChat((s) => s.sending);
  const readOnly = useWorkspace((s) => s.role === "viewer");
  const counts = { error: 0, warning: 0, info: 0 };
  for (const i of issues) counts[i.severity]++;

  return (
    <div className="space-y-3 p-4">
      <div>
        <h2 className="text-sm font-semibold">{MODULE_LABEL[module]} review</h2>
        <p className={cn("text-xs", issues.length ? "text-muted-foreground" : "text-added")}>
          {issues.length === 0
            ? "No issues found."
            : [
                counts.error && `${counts.error} error${counts.error === 1 ? "" : "s"}`,
                counts.warning && `${counts.warning} warning${counts.warning === 1 ? "" : "s"}`,
                counts.info && `${counts.info} suggestion${counts.info === 1 ? "" : "s"}`,
              ]
                .filter(Boolean)
                .join(" · ")}
        </p>
      </div>
      {issues.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed px-4 py-8 text-center">
          <CheckCircle2 className="size-6 text-added" aria-hidden />
          <p className="mt-2 text-sm font-medium">Looks good</p>
          <p className="mt-1 text-xs text-muted-foreground">Nothing is missing in this module right now.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {issues.map((i) => (
            <IssueCard key={i.id} issue={i} busy={busy} readOnly={readOnly} />
          ))}
        </ul>
      )}
    </div>
  );
}
