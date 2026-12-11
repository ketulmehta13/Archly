"use client";

import { useEffect } from "react";
import { MODULE_IDS, MODULE_LABEL } from "@/core/modules/common";
import type { ModuleId } from "@/core/modules/common";
import { enabledModules } from "@/core/ops/spec";
import type { ModuleStatus } from "@/core/spec/progress";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { useHealth } from "./health/use-health";

/** Every step of the blueprint, in order. Export is the last step, not a module. */
type Step = ModuleId | "export";
const STEPS: Step[] = [...MODULE_IDS, "export"];
const STEP_LABEL: Record<Step, string> = { ...MODULE_LABEL, export: "Export" };

const STATUS_LABEL: Record<ModuleStatus, string> = { empty: "not started", started: "in progress", done: "done" };
const DOT: Record<ModuleStatus, string> = {
  empty: "bg-muted-foreground/30",
  started: "bg-primary/60",
  done: "bg-added",
};

/**
 * The module stepper, a segmented pill in the centre of the top bar: always all
 * six steps, each with a status dot (not started / in progress / done) and a
 * count of open issues. The open step lives in the URL (?m=backend).
 */
export function ModuleBar() {
  const enabled = enabledModules();
  const module = useUi((s) => s.module);
  const exportOpen = useUi((s) => s.exportOpen);
  const setModule = useUi((s) => s.setModule);
  const openExport = useUi((s) => s.openExport);
  const health = useHealth();
  const current: Step = exportOpen ? "export" : module;

  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("m");
    if (m === "export") openExport();
    else if (m && (MODULE_IDS as readonly string[]).includes(m) && enabled.includes(m as ModuleId)) setModule(m as ModuleId);
  }, []); // read the URL once, on mount
  useEffect(() => {
    const url = new URL(window.location.href);
    if (current === "database") url.searchParams.delete("m");
    else url.searchParams.set("m", current);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [current]);

  return (
    <nav aria-label="Blueprint steps" className="min-w-0 overflow-x-auto [scrollbar-width:none]">
      <div role="tablist" aria-label="Modules" className="flex w-max items-center gap-0.5 rounded-lg bg-muted/70 p-0.5">
        {STEPS.map((step) => {
          const available = step === "export" || enabled.includes(step);
          const selected = step === current;
          const mh = step === "export" ? null : health.modules.find((m) => m.module === step);
          const count = mh?.issues ?? 0;
          return (
            <button
              key={step}
              role="tab"
              type="button"
              aria-selected={selected}
              disabled={!available}
              onClick={() => (step === "export" ? openExport() : setModule(step))}
              title={
                mh
                  ? `${STEP_LABEL[step]}: ${STATUS_LABEL[mh.status]}${count ? ` · ${count} issue${count === 1 ? "" : "s"}` : ""}`
                  : `Export · health ${health.score}`
              }
              className={cn(
                "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-[color,background-color,box-shadow] duration-150",
                selected
                  ? "bg-card text-foreground shadow-surface ring-1 ring-border"
                  : "text-muted-foreground hover:text-foreground",
                !available && "cursor-not-allowed opacity-50",
              )}
            >
              {mh && <span className={cn("size-1.5 rounded-full", DOT[mh.status])} aria-hidden />}
              {STEP_LABEL[step]}
              {mh && <span className="sr-only">, {STATUS_LABEL[mh.status]}</span>}
              {count > 0 && (
                <span
                  className="rounded-full bg-modified/15 px-1.5 text-[11px] leading-4 font-semibold text-modified"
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
