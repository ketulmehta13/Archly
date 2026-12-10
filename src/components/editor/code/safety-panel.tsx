"use client";

import { AlertTriangle, ChevronDown, Info, ShieldAlert, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Checkbox, Input } from "@/components/ui/fields";
import { countFindings, formatCounts, type SafetyFinding, type Severity } from "@/core/safety";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";

const STYLE: Record<Severity, { icon: typeof Info; tone: string; label: string }> = {
  danger: { icon: ShieldAlert, tone: "text-destructive", label: "Danger" },
  warning: { icon: AlertTriangle, tone: "text-modified", label: "Warning" },
  info: { icon: Info, tone: "text-muted-foreground", label: "Info" },
};

function FindingRow({ f }: { f: SafetyFinding }) {
  const s = STYLE[f.severity];
  return (
    <li className="rounded-md border bg-card p-2">
      <details className="group">
        <summary className="flex cursor-pointer list-none gap-1.5 text-[11px] leading-snug">
          <s.icon className={cn("mt-px size-3.5 shrink-0", s.tone)} aria-label={s.label} />
          <span className="min-w-0 flex-1">
            <span className={cn("font-semibold", s.tone)}>{s.label}</span>{" "}
            <span className="font-mono text-[10px] text-muted-foreground">{f.code}</span>
            <span className="block text-foreground">{f.message}</span>
          </span>
          <ChevronDown className="mt-px size-3 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-1.5 space-y-1 pl-5 text-[11px] text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">Why it matters: </span>
            {f.whyItMatters}
          </p>
          {f.saferAlternative && (
            <p>
              <span className="font-medium text-foreground">Safer: </span>
              {f.saferAlternative}
            </p>
          )}
        </div>
      </details>
    </li>
  );
}

/** Row estimates for the tables the findings touch; they raise or lower severities. */
function RowEstimates({ tables }: { tables: string[] }) {
  const estimates = useUi((s) => s.rowEstimates);
  const setRowEstimate = useUi((s) => s.setRowEstimate);
  if (!tables.length) return null;
  return (
    <details className="text-[11px] text-muted-foreground">
      <summary className="cursor-pointer">Estimated rows per table (optional)</summary>
      <p className="mt-1">
        Empty tables lower data-loss findings to info; tables over 1,000,000 rows raise lock findings to danger. A live
        PostgreSQL import fills these in.
      </p>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        {tables.map((t) => (
          <label key={t} className="flex items-center gap-1.5">
            <span className="w-24 truncate font-mono" title={t}>
              {t}
            </span>
            <Input
              type="number"
              min={0}
              inputMode="numeric"
              aria-label={`Estimated rows in ${t}`}
              placeholder="unknown"
              className="h-6 text-[11px]"
              value={estimates[t] ?? ""}
              onChange={(e) => setRowEstimate(t, e.target.value === "" ? null : Number(e.target.value))}
            />
          </label>
        ))}
      </div>
    </details>
  );
}

/**
 * The migration safety check, shown before download. Danger findings need an
 * explicit confirmation; `confirmed` is owned by the caller so it can gate the
 * download button.
 */
export function SafetyPanel({
  findings,
  confirmed,
  onConfirmedChange,
  action = "download this migration",
}: {
  findings: SafetyFinding[];
  confirmed: boolean;
  onConfirmedChange: (v: boolean) => void;
  /** What the confirmation unlocks, e.g. "open this pull request". */
  action?: string;
}) {
  const [showInfo, setShowInfo] = useState(false);
  const counts = countFindings(findings);
  const tables = [...new Set(findings.flatMap((f) => f.tables))].sort();
  const visible = showInfo ? findings : findings.filter((f) => f.severity !== "info");

  return (
    <section aria-label="Migration safety check" className="space-y-1.5">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold">
        {counts.danger ? (
          <ShieldAlert className="size-3.5 text-destructive" aria-hidden />
        ) : (
          <ShieldCheck className="size-3.5 text-primary" aria-hidden />
        )}
        Safety check
        <span className="font-normal text-muted-foreground">· {formatCounts(counts)}</span>
        {counts.info > 0 && (
          <button
            type="button"
            className="ml-auto text-[11px] font-normal text-muted-foreground underline"
            onClick={() => setShowInfo((v) => !v)}
          >
            {showInfo ? "Hide info" : `Show info (${counts.info})`}
          </button>
        )}
      </h3>
      {visible.length > 0 && (
        <ul className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
          {visible.map((f, i) => (
            <FindingRow key={`${f.code}-${i}`} f={f} />
          ))}
        </ul>
      )}
      <RowEstimates tables={tables} />
      {counts.danger > 0 && (
        <Checkbox
          className="rounded-md bg-destructive/10 px-2 py-1.5 text-destructive"
          label={`I've reviewed the ${counts.danger} danger finding${counts.danger === 1 ? "" : "s"} and want to ${action}`}
          checked={confirmed}
          onChange={(e) => onConfirmedChange(e.target.checked)}
        />
      )}
    </section>
  );
}
