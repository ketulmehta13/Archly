"use client";

import { Check, ListChecks, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { specOpTone } from "@/core/ops/spec";
import { cn } from "@/lib/utils";
import { inModule, selectedOps, useChat } from "@/stores/chat";
import type { ChatDraft } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

/** Stable empty selection: a fresh [] per render would loop the store subscription. */
const NONE: number[] = [];

export function ToneCounts({ draft, excluded }: { draft: ChatDraft; excluded: number[] }) {
  const counts = { add: 0, change: 0, remove: 0 };
  for (const op of selectedOps(draft, excluded)) counts[specOpTone(op)]++;
  const parts = [
    { n: counts.add, sign: "+", cls: "bg-added/15 text-added" },
    { n: counts.change, sign: "~", cls: "bg-modified/15 text-modified" },
    { n: counts.remove, sign: "−", cls: "bg-removed/15 text-removed" },
  ].filter((p) => p.n > 0);
  return (
    <span className="flex gap-1 font-mono text-[11px]">
      {parts.map((p) => (
        <span key={p.sign} className={cn("rounded px-1.5 py-0.5", p.cls)}>
          {p.sign}
          {p.n}
        </span>
      ))}
    </span>
  );
}

/**
 * The sticky review bar at the bottom of a module page while an AI draft is
 * waiting: "3 changes · Review each · Reject · Accept all". "Review each"
 * highlights the changes in the module (green / amber / red) and opens the
 * panel where each change can be switched off. The database canvas has its
 * own diff bar while reviewing, so there this bar covers the "ready" state.
 */
export function DraftBar() {
  const module = useUi((s) => s.module);
  const chatOpen = useUi((s) => s.chatOpen);
  const viewer = useWorkspace((s) => s.role === "viewer");
  const message = useChat((s) => s.messages.findLast((m) => m.draft?.status === "pending" && inModule(module)(m)));
  const reviewing = useChat((s) => Boolean(message && s.reviewing === message.id));
  const excluded = useChat((s) => (message && s.reviewing === message.id ? s.excluded : NONE));
  const sending = useChat((s) => s.sending);
  const { apply, discard, startReview, exitReview } = useChat.getState();

  if (!message?.draft || viewer) return null;
  if (reviewing ? module === "database" : chatOpen) return null;
  const draft = message.draft;
  const total = draft.ops.length;
  const selected = total - excluded.length;
  const acceptLabel = selected === total ? (total === 1 ? "Accept" : "Accept all") : `Accept ${selected} of ${total}`;

  return (
    <div
      role="region"
      aria-label="AI draft review"
      className="surface-float animate-in-up pointer-events-auto flex w-[min(640px,100%)] flex-wrap items-center gap-x-3 gap-y-2 py-1.5 pr-1.5 pl-3"
    >
      <span className="flex items-center gap-1.5 text-[13px] font-medium">
        <Sparkles className="size-4 text-primary" aria-hidden />
        {total} change{total === 1 ? "" : "s"}
      </span>
      <ToneCounts draft={draft} excluded={excluded} />
      <span className="ml-auto flex items-center gap-1">
        {reviewing ? (
          <Button size="sm" variant="ghost" className="h-8" onClick={exitReview} title="Hide the highlights and keep the draft">
            Hide highlights
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="h-8"
            onClick={() => {
              startReview(message.id);
              useUi.getState().openChat();
            }}
          >
            <ListChecks /> Review each
          </Button>
        )}
        <Button size="sm" variant="ghost" className="h-8 text-muted-foreground hover:text-destructive" onClick={() => discard(message.id)}>
          <X /> Reject
        </Button>
        <Button size="sm" className="h-8" disabled={selected === 0 || sending} onClick={() => void apply(message.id)}>
          <Check /> {acceptLabel}
        </Button>
      </span>
    </div>
  );
}
