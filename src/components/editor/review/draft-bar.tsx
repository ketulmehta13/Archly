"use client";

import { Check, Eye, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/fields";
import { specOpTone } from "@/core/ops/spec";
import { cn } from "@/lib/utils";
import { inModule, selectedOps, useChat } from "@/stores/chat";
import type { ChatDraft } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

/** Stable empty selection: a fresh [] per render would loop the store subscription. */
const NONE: number[] = [];

function ToneCounts({ draft, excluded }: { draft: ChatDraft; excluded: number[] }) {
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
 * Accept / reject bar for the current module's AI draft, in the main area, so
 * a draft can be reviewed without opening the chat. While the draft is
 * previewed it shows the review controls; otherwise it appears only when the
 * chat (which shows the same draft) is closed. The database canvas has its own
 * review bar with a schema diff, so there this bar only covers the "ready" state.
 */
export function DraftBar({ floating }: { floating?: boolean }) {
  const module = useUi((s) => s.module);
  const chatOpen = useUi((s) => s.chatOpen);
  const viewer = useWorkspace((s) => s.role === "viewer");
  const message = useChat((s) =>
    s.messages.findLast((m) => m.draft?.status === "pending" && inModule(module)(m)),
  );
  const reviewing = useChat((s) => Boolean(message && s.reviewing === message.id));
  const excluded = useChat((s) => (message && s.reviewing === message.id ? s.excluded : NONE));
  const sending = useChat((s) => s.sending);
  const { apply, discard, startReview, exitReview } = useChat.getState();

  if (!message?.draft || viewer) return null;
  if (reviewing ? module === "database" : chatOpen) return null;
  const draft = message.draft;
  const selected = draft.ops.length - excluded.length;
  const applyLabel =
    selected === draft.ops.length ? (selected === 1 ? "Apply" : "Apply all") : `Apply ${selected} of ${draft.ops.length}`;

  return (
    <div
      className={cn(
        floating ? "pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-4" : "shrink-0 px-6 pt-3",
      )}
    >
      <div
        role="region"
        aria-label="AI draft"
        className={cn(
          "pointer-events-auto mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card/95 px-3 py-2 backdrop-blur",
          floating ? "shadow-lg" : "w-full",
        )}
      >
        <span className="flex items-center gap-1.5 text-sm font-medium">
          {reviewing ? (
            <Eye className="size-4 text-primary" aria-hidden />
          ) : (
            <Sparkles className="size-4 text-primary" aria-hidden />
          )}
          {reviewing ? "Reviewing AI draft" : "AI draft ready"}
        </span>
        <ToneCounts draft={draft} excluded={excluded} />
        <span className="ml-auto flex items-center gap-1.5">
          <Button size="sm" disabled={selected === 0 || sending} onClick={() => void apply(message.id)}>
            <Check /> {applyLabel}
          </Button>
          {!reviewing && (
            <Button size="sm" variant="outline" onClick={() => startReview(message.id)}>
              <Eye /> Preview
            </Button>
          )}
          <Button size="sm" variant={reviewing ? "outline" : "ghost"} onClick={() => discard(message.id)}>
            <X /> Discard
          </Button>
          {reviewing && (
            <Button size="sm" variant="ghost" onClick={exitReview} title="Close the preview and keep the draft">
              Close <Kbd>Esc</Kbd>
            </Button>
          )}
        </span>
      </div>
    </div>
  );
}
