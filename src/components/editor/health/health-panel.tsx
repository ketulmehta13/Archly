"use client";

import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { MODULE_LABEL } from "@/core/modules/common";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { IssueCard } from "../issues/issues-panel";
import { scoreTone, useHealth } from "./use-health";

/** A circular 0–100 gauge. */
export function ScoreRing({ score, size = 20, stroke = 2.5, className }: { score: number; size?: number; stroke?: number; className?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cn("-rotate-90", scoreTone(score), className)} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, score)) / 100)}
        className="transition-[stroke-dashoffset] duration-300"
      />
    </svg>
  );
}

/** Top-bar pill: the health score; opens the Health panel. */
export function HealthPill() {
  const health = useHealth();
  const open = useUi((s) => s.inspectorOpen && s.rightTab === "health");
  return (
    <button
      type="button"
      onClick={() => (open ? useUi.getState().setInspectorOpen(false) : useUi.getState().setRightTab("health"))}
      aria-pressed={open}
      title={`Health ${health.score}/100: ${health.label}. Open the Health panel.`}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition-colors hover:bg-muted",
        open && "bg-muted",
      )}
    >
      <ScoreRing score={health.score} size={16} stroke={2} />
      <span className="tabular-nums">{health.score}</span>
      <span className="sr-only">health score</span>
    </button>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Side panel tab: overall score, per-module scores, and every open issue with its fix. */
export function HealthPanel() {
  const health = useHealth();
  const module = useUi((s) => s.module);
  const exportOpen = useUi((s) => s.exportOpen);
  const busy = useChat((s) => s.sending);
  const readOnly = useWorkspace((s) => s.role === "viewer");
  const [scope, setScope] = useState<"module" | "all">("module");
  const all = exportOpen || scope === "all";
  const issues = all ? health.issues : health.issues.filter((i) => i.module === module);
  const { error, warning, info } = health.counts;

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-3">
        <div className="relative">
          <ScoreRing score={health.score} size={48} stroke={4} />
          <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">
            {health.score}
          </span>
        </div>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">{health.label}</h2>
          <p className="text-xs text-muted-foreground">
            {error + warning + info === 0
              ? "No open issues"
              : [error && plural(error, "error"), warning && plural(warning, "warning"), info && plural(info, "suggestion")]
                  .filter(Boolean)
                  .join(" · ")}
          </p>
        </div>
      </div>

      <ul className="space-y-0.5" aria-label="Module scores">
        {health.modules.map((m) => (
          <li key={m.module}>
            <button
              type="button"
              onClick={() => useUi.getState().setModule(m.module)}
              className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-xs transition-colors hover:bg-muted"
            >
              <span className="w-24 truncate text-left">{MODULE_LABEL[m.module]}</span>
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className={cn("block h-full rounded-full bg-current transition-[width] duration-300", scoreTone(m.score))}
                  style={{ width: `${m.score}%` }}
                />
              </span>
              <span className="w-7 text-right font-medium tabular-nums">{m.score}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">Issues</h3>
        {!exportOpen && (
          <div role="tablist" aria-label="Issue scope" className="flex rounded-md bg-muted p-0.5 text-[11px] font-medium">
            {(
              [
                ["module", MODULE_LABEL[module]],
                ["all", "All modules"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={scope === id}
                onClick={() => setScope(id)}
                className={cn(
                  "rounded px-2 py-0.5 transition-colors",
                  scope === id ? "bg-card text-foreground shadow-surface" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {issues.length === 0 ? (
        <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <CheckCircle2 className="size-4 text-added" aria-hidden /> No issues
        </p>
      ) : (
        <ul className="space-y-1.5">
          {issues.map((i) => (
            <IssueCard key={i.id} issue={i} busy={busy} readOnly={readOnly} showModule={all} />
          ))}
        </ul>
      )}
    </div>
  );
}
