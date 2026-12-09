"use client";

import { AlertCircle, Check, Eye, X } from "lucide-react";
import { summarizeDiff } from "@/core/ops/changes";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/fields";
import type { ReviewPreview } from "@/lib/review";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";

/** Floating banner over the canvas while an AI draft is being reviewed. */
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
  const summary = preview.ok ? summarizeDiff(preview.before, preview.after, preview.changes) : null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-4">
      <div
        role="region"
        aria-label="Draft review"
        className="pointer-events-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card/95 px-3 py-2 shadow-lg backdrop-blur"
      >
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <Eye className="size-4 text-primary" aria-hidden /> Reviewing AI draft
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

        <span className="ml-auto flex items-center gap-1.5">
          <Button size="sm" disabled={!preview.ok || selected === 0} onClick={() => void apply(messageId)}>
            <Check /> Apply {selected === total ? "all" : `${selected} of ${total}`}
          </Button>
          <Button size="sm" variant="outline" onClick={() => discard(messageId)}>
            <X /> Discard
          </Button>
          <Button size="sm" variant="ghost" onClick={exitReview} title="Close the preview and keep the draft">
            Close <Kbd>Esc</Kbd>
          </Button>
        </span>
      </div>
    </div>
  );
}
