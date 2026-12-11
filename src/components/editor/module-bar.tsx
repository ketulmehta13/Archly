"use client";

import { Check } from "lucide-react";
import { useEffect, useMemo } from "react";
import { MODULE_IDS, MODULE_LABEL } from "@/core/modules/common";
import type { ModuleId } from "@/core/modules/common";
import { validateModule } from "@/core/modules/validators";
import { enabledModules } from "@/core/ops/spec";
import { moduleProgress } from "@/core/spec/progress";
import type { ModuleStatus } from "@/core/spec/progress";
import { joinSpec } from "@/core/spec/types";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { useLint } from "./lint/lint-panel";

/** Every step of the blueprint, in order. Export is the last step, not a module. */
type Step = ModuleId | "export";
const STEPS: Step[] = [...MODULE_IDS, "export"];
const STEP_LABEL: Record<Step, string> = { ...MODULE_LABEL, export: "Export" };

const STATUS_LABEL: Record<ModuleStatus, string> = {
  empty: "not started",
  started: "in progress",
  done: "done",
};

/**
 * Module stepper under the top bar: always all six steps, each with its number
 * (a check once done) and a count of open issues. Steps that are not available
 * yet are shown but disabled, so the whole journey is always visible.
 */
export function ModuleBar() {
  const enabled = enabledModules();
  const module = useUi((s) => s.module);
  const setModule = useUi((s) => s.setModule);
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  const lint = useLint();
  const { progress, issues } = useMemo(() => {
    const spec = joinSpec(schema, extras);
    const counts = Object.fromEntries(
      MODULE_IDS.map((m) => [m, m === "database" ? 0 : validateModule(m, spec).filter((i) => i.severity !== "info").length]),
    ) as Record<ModuleId, number>;
    return { progress: moduleProgress(spec), issues: counts };
  }, [schema, extras]);
  const issueCount = (m: ModuleId) => (m === "database" ? lint.filter((i) => i.severity === "warning").length : issues[m]);

  // The open module lives in the URL (?m=requirements) so it can be linked and survives reloads.
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("m");
    if (m && (MODULE_IDS as readonly string[]).includes(m) && enabled.includes(m as ModuleId)) setModule(m as ModuleId);
  }, []); // read the URL once, on mount
  useEffect(() => {
    const url = new URL(window.location.href);
    if (module === "database") url.searchParams.delete("m");
    else url.searchParams.set("m", module);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [module]);

  return (
    <nav
      aria-label="Blueprint steps"
      className="flex h-10 shrink-0 overflow-x-auto overflow-y-hidden bg-card px-3 shadow-[inset_0_-1px_0_var(--border)] [scrollbar-width:thin]"
    >
      <div role="tablist" aria-label="Modules" className="flex items-stretch gap-1">
        {STEPS.map((step, i) => {
          const available = step !== "export" && enabled.includes(step);
          const current = step === module;
          const status = step === "export" ? null : progress[step].status;
          const count = available ? issueCount(step) : 0;
          const done = status === "done";
          return (
            <button
              key={step}
              role="tab"
              type="button"
              aria-selected={current}
              disabled={!available}
              onClick={() => available && setModule(step as ModuleId)}
              title={
                !available
                  ? "Not available yet"
                  : `${progress[step].detail}${count ? ` · ${count} issue${count === 1 ? "" : "s"}` : ""}`
              }
              className={cn(
                "flex shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors",
                current ? "border-primary text-foreground" : "border-transparent text-muted-foreground",
                available ? "hover:text-foreground" : "cursor-not-allowed opacity-50",
              )}
            >
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-full text-[11px] tabular-nums",
                  done ? "bg-added/15 text-added" : current ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                )}
                aria-hidden
              >
                {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              {STEP_LABEL[step]}
              {status && available && <span className="sr-only">, {STATUS_LABEL[status]}</span>}
              {count > 0 && (
                <span
                  className="rounded-full bg-modified/15 px-1.5 text-[11px] font-semibold text-modified tabular-nums"
                  aria-label={`${count} issue${count === 1 ? "" : "s"}`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
