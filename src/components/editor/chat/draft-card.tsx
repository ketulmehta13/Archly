"use client";

import { AlertTriangle, Check, Eye, Minus, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { describeSpecOp, specOpTone } from "@/core/ops/spec";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import type { ChatDraft } from "@/stores/chat";
import { useUi } from "@/stores/ui";

const toneIcon = {
  add: <Plus className="size-3 text-added" aria-hidden />,
  remove: <Minus className="size-3 text-removed" aria-hidden />,
  change: <Pencil className="size-3 text-modified" aria-hidden />,
};

/** Stable empty selection: a fresh [] per render would loop the store subscription. */
const NONE: number[] = [];

const statusLabel: Record<ChatDraft["status"], string> = {
  pending: "Awaiting review",
  applied: "Applied",
  discarded: "Discarded",
  superseded: "Superseded by a newer draft",
};

export function DraftCard({ messageId, draft }: { messageId: string; draft: ChatDraft }) {
  const apply = useChat((s) => s.apply);
  const discard = useChat((s) => s.discard);
  const startReview = useChat((s) => s.startReview);
  const toggleOp = useChat((s) => s.toggleOp);
  const reviewing = useChat((s) => s.reviewing === messageId);
  const excluded = useChat((s) => (s.reviewing === messageId ? s.excluded : NONE));
  const pending = draft.status === "pending";
  const selected = draft.ops.length - excluded.length;
  const where = useUi((s) => (s.module === "database" ? " on canvas" : ""));

  return (
    <div
      className={cn(
        "mt-2 rounded-lg border bg-background/60 text-xs",
        pending ? "border-primary/40" : "opacity-75",
        reviewing && "ring-2 ring-primary/30",
      )}
    >
      <div className="flex items-center justify-between border-b px-3 py-1.5">
        <span className="font-medium">
          {draft.ops.length} change{draft.ops.length === 1 ? "" : "s"}
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          {draft.status === "applied" && <Check className="size-3 text-added" aria-hidden />}
          {reviewing ? `Previewing${where}` : statusLabel[draft.status]}
          {draft.attempts > 1 && (
            <span
              title="The first attempt failed validation and was corrected automatically"
              className="inline-flex items-center gap-0.5"
            >
              · <RotateCcw className="size-3" aria-hidden /> {draft.attempts}
            </span>
          )}
        </span>
      </div>

      <ul className="max-h-56 space-y-1 overflow-y-auto px-3 py-2 font-mono text-[11px]">
        {draft.ops.map((op, i) => {
          const off = excluded.includes(i);
          return (
            <li key={i} className={cn("flex items-start gap-1.5", off && "opacity-50")}>
              {reviewing && pending ? (
                <input
                  type="checkbox"
                  className="mt-0.5 size-3 accent-[var(--primary)]"
                  checked={!off}
                  onChange={() => toggleOp(i)}
                  aria-label={`Include: ${describeSpecOp(op)}`}
                />
              ) : (
                <span className="mt-0.5">{toneIcon[specOpTone(op)]}</span>
              )}
              <span className={cn("break-words", off && "line-through")}>{describeSpecOp(op)}</span>
            </li>
          );
        })}
      </ul>

      {draft.warnings.length > 0 && (
        <ul className="space-y-1 border-t px-3 py-2 text-amber-600 dark:text-amber-400">
          {draft.warnings.map((w, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span>{w.message}</span>
            </li>
          ))}
        </ul>
      )}

      {pending && (
        <div className="flex flex-wrap gap-2 border-t px-3 py-2">
          <Button size="sm" disabled={selected === 0} onClick={() => void apply(messageId)}>
            <Check /> Apply{selected < draft.ops.length ? ` ${selected}` : ""}
          </Button>
          {!reviewing && (
            <Button size="sm" variant="outline" onClick={() => startReview(messageId)}>
              <Eye /> Preview{where}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => discard(messageId)}>
            <X /> Discard
          </Button>
        </div>
      )}
    </div>
  );
}
