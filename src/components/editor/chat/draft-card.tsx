"use client";

import { AlertTriangle, Check, Minus, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { describeOp, opTone } from "@/core/ops/describe";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import type { ChatDraft } from "@/stores/chat";

const toneIcon = {
  add: <Plus className="size-3 text-added" aria-hidden />,
  remove: <Minus className="size-3 text-removed" aria-hidden />,
  change: <Pencil className="size-3 text-modified" aria-hidden />,
};

const statusLabel: Record<ChatDraft["status"], string> = {
  pending: "Awaiting review",
  applied: "Applied",
  discarded: "Discarded",
  superseded: "Superseded by a newer draft",
};

export function DraftCard({ messageId, draft }: { messageId: string; draft: ChatDraft }) {
  const apply = useChat((s) => s.apply);
  const discard = useChat((s) => s.discard);
  const pending = draft.status === "pending";

  return (
    <div
      className={cn(
        "mt-2 rounded-lg border bg-background/60 text-xs",
        pending ? "border-primary/40" : "opacity-75",
      )}
    >
      <div className="flex items-center justify-between border-b px-3 py-1.5">
        <span className="font-medium">
          {draft.ops.length} change{draft.ops.length === 1 ? "" : "s"}
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          {draft.status === "applied" && <Check className="size-3 text-added" aria-hidden />}
          {statusLabel[draft.status]}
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
        {draft.ops.map((op, i) => (
          <li key={i} className="flex items-start gap-1.5">
            <span className="mt-0.5">{toneIcon[opTone(op)]}</span>
            <span className="break-words">{describeOp(op)}</span>
          </li>
        ))}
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
        <div className="flex gap-2 border-t px-3 py-2">
          <Button size="sm" onClick={() => apply(messageId)}>
            <Check /> Apply
          </Button>
          <Button size="sm" variant="ghost" onClick={() => discard(messageId)}>
            <X /> Discard
          </Button>
        </div>
      )}
    </div>
  );
}
