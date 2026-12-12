"use client";

import { AlertCircle, Check, Eye, X } from "lucide-react";
import { useUi } from "@/stores/ui";
import { summarizeDiff } from "@/core/ops/changes";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/fields";
import type { ReviewPreview } from "@/lib/review";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";

/** Sticky bar at the bottom of the canvas while an AI draft is highlighted on it. */
export function ReviewBar({
  messageId,
  preview,
  selected,
  total,
}: {
  messageId: string;
  preview: ReviewPreview;
  selected: number;
  total: number;
}) {
  const apply = useChat((s) => s.apply);
  const discard = useChat((s) => s.discard);
  const exitReview = useChat((s) => s.exitReview);
  const chatOpen = useUi((s) => s.chatOpen);
  const summary = preview.ok ? summarizeDiff(preview.before, preview.after, preview.changes) : null;

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4",
        // Stay clear of the open AI drawer, like the module review bar.
        chatOpen && "md:pr-[424px]",
      )}
    >
      <div
        role="region"
        aria-label="Draft review"
        className="surface-float animate-in-up pointer-events-auto flex w-[min(720px,100%)] flex-wrap items-center gap-x-3 gap-y-2 py-1.5 pr-1.5 pl-3"
      >
        <span className="flex items-center gap-1.5 text-[13px] font-medium">
          <Eye className="size-4 text-primary" aria-hidden /> {total} change{total === 1 ? "" : "s"}
        </span>

        {summary ? (
          <span className="flex flex-wrap gap-1 font-mono text-[11px]">
            {summary.parts.length === 0 && <span className="text-muted-foreground">no visible changes</span>}
            {summary.parts.map((p) => (
              <span
                key={p}
                className={cn(
                  "rounded px-1.5 py-0.5",
                  p.startsWith("+") && "bg-added/15 text-added",
                  p.startsWith("−") && "bg-removed/15 text-removed",
                  p.startsWith("~") && "bg-modified/15 text-modified",
                )}
              >
                {p}
              </span>
            ))}
          </span>
        ) : (
          !preview.ok && (
            <span className="flex max-w-md items-center gap-1.5 text-xs text-destructive">
              <AlertCircle className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">The selected changes don&apos;t apply: {preview.errors[0]?.message}</span>
            </span>
          )
        )}

        <span className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" className="h-8" onClick={exitReview} title="Hide the highlights and keep the draft">
            Hide <Kbd>Esc</Kbd>
          </Button>
          {!chatOpen && (
            <Button size="sm" variant="ghost" className="h-8" onClick={() => useUi.getState().openChat()}>
              Review each
            </Button>
          )}
          <Button size="sm" variant="ghost" className="h-8 text-muted-foreground hover:text-destructive" onClick={() => discard(messageId)}>
            <X /> Reject
          </Button>
          <Button size="sm" className="h-8" disabled={!preview.ok || selected === 0} onClick={() => void apply(messageId)}>
            <Check /> {selected === total ? (total === 1 ? "Accept" : "Accept all") : `Accept ${selected} of ${total}`}
          </Button>
        </span>
      </div>
    </div>
  );
}
