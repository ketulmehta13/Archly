"use client";

import { useEffect, useMemo } from "react";
import { MODULE_IDS, MODULE_LABEL } from "@/core/modules/common";
import type { ModuleId } from "@/core/modules/common";
import { enabledModules } from "@/core/ops/spec";
import { moduleProgress } from "@/core/spec/progress";
import type { ModuleStatus } from "@/core/spec/progress";
import { joinSpec } from "@/core/spec/types";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

const DOT: Record<ModuleStatus, string> = {
  empty: "bg-muted-foreground/40",
  started: "bg-modified",
  done: "bg-added",
};

const STATUS_LABEL: Record<ModuleStatus, string> = {
  empty: "not started",
  started: "in progress",
  done: "done",
};

/**
 * Module stepper under the top bar, styled like the side panel tabs. It only
 * appears once a project has more than one module, so a database-only editor
 * looks exactly as it always has.
 */
export function ModuleBar() {
  const modules = enabledModules();
  const module = useUi((s) => s.module);
  const setModule = useUi((s) => s.setModule);
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  const progress = useMemo(() => moduleProgress(joinSpec(schema, extras)), [schema, extras]);

  // The open module lives in the URL (?m=requirements) so it can be linked and survives reloads.
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("m");
    if (m && (MODULE_IDS as readonly string[]).includes(m) && modules.includes(m as ModuleId)) setModule(m as ModuleId);
  }, []); // read the URL once, on mount
  useEffect(() => {
    const url = new URL(window.location.href);
    if (module === "database") url.searchParams.delete("m");
    else url.searchParams.set("m", module);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [module]);

  if (modules.length < 2) return null;

  return (
    <div
      className="flex h-10 shrink-0 items-end gap-0.5 overflow-x-auto border-b bg-card px-3"
    >
      <div role="tablist" aria-label="Modules" className="flex items-end gap-0.5">
        {modules.map((m, i) => {
          const p = progress[m];
          return (
            <button
              key={m}
              role="tab"
              type="button"
              aria-selected={module === m}
              onClick={() => setModule(m)}
              title={p.detail}
              className={cn(
                "relative -mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-xs font-medium transition-colors",
                module === m
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="tabular-nums text-muted-foreground">{i + 1}</span>
              {MODULE_LABEL[m]}
              <span className={cn("size-1.5 rounded-full", DOT[p.status])} aria-label={STATUS_LABEL[p.status]} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
