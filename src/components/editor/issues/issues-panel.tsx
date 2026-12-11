"use client";

import { AlertCircle, AlertTriangle, ArrowRight, Info, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MODULE_LABEL } from "@/core/modules/common";
import type { SpecIssue } from "@/core/spec/issues";
import { runOps } from "@/lib/run-ops";
import { PRIMARY_LABEL } from "@/lib/module-copy";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";

const ICON = {
  error: <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Error" />,
  warning: <AlertTriangle className="mt-0.5 size-4 shrink-0 text-modified" aria-label="Warning" />,
  info: <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Suggestion" />,
};

/** One issue: what is wrong, and its one-click fix, AI fix, or a link to the module's main action. */
export function IssueCard({
  issue,
  busy,
  readOnly,
  showModule,
}: {
  issue: SpecIssue;
  busy: boolean;
  readOnly: boolean;
  /** Listing several modules: label the module and offer to go there. */
  showModule?: boolean;
}) {
  const elsewhere = useUi((s) => s.exportOpen || s.module !== issue.module);
  const goTo = () => useUi.getState().setModule(issue.module);
  const askAi = () => {
    if (!issue.aiPrompt) return;
    goTo();
    useUi.getState().setChatMode("draft");
    void useChat.getState().send(issue.aiPrompt);
  };
  // Fixed by the page's main action: link to it rather than repeat it here.
  const primary = issue.primary ? PRIMARY_LABEL[issue.module] : undefined;
  return (
    <li className="rounded-lg border bg-card px-3 py-2.5 transition-colors hover:border-foreground/15">
      <div className="flex gap-2">
        {ICON[issue.severity]}
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-1.5 text-[13px] font-medium">
            <span className="min-w-0 flex-1">{issue.title}</span>
            {showModule && <span className="shrink-0 text-[11px] font-normal text-muted-foreground">{MODULE_LABEL[issue.module]}</span>}
          </p>
          <p className="mt-0.5 text-[13px] break-words text-muted-foreground">{issue.message}</p>
          {!readOnly && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {primary ? (
                <button
                  type="button"
                  onClick={() => {
                    goTo();
                    useUi.getState().requestPrimary();
                  }}
                  className="inline-flex h-7 items-center gap-1 text-[13px] font-medium text-primary hover:underline"
                >
                  {primary} <ArrowRight className="size-3.5" aria-hidden />
                </button>
              ) : (
                <>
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
                </>
              )}
              {showModule && elsewhere && (
                <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground" onClick={goTo}>
                  Open {MODULE_LABEL[issue.module]} <ArrowRight />
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
