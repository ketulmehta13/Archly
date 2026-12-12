"use client";

import { Loader2, Sparkles } from "lucide-react";
import { Kbd } from "@/components/ui/fields";
import { MODULE_LABEL } from "@/core/modules/common";
import { cn } from "@/lib/utils";
import { inModule, useChat } from "@/stores/chat";
import { CHAT_TOGGLE_ID, useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { DraftBar } from "../review/draft-bar";
import { ChatPanel } from "./chat-panel";

/** The open module has an AI draft waiting for review. */
function usePendingDraft(): boolean {
  const module = useUi((s) => s.module);
  return useChat((s) => s.messages.some((m) => m.draft?.status === "pending" && inModule(module)(m)));
}

/** The floating "Ask Archly…" pill at the bottom centre; click or Ctrl/⌘ K opens the AI panel. */
function CommandPill() {
  const module = useUi((s) => s.module);
  const context = useUi((s) => s.aiContext);
  const sending = useChat((s) => s.sending);
  const pending = usePendingDraft();
  const label = context ? `Ask Archly to change ${context.kind.toLowerCase()} ${context.label}…` : `Ask Archly to change ${MODULE_LABEL[module]}…`;
  return (
    <button
      id={CHAT_TOGGLE_ID}
      type="button"
      aria-haspopup="dialog"
      aria-controls="ai-panel"
      aria-expanded={false}
      onClick={() => useUi.getState().openChat()}
      className="surface-float pointer-events-auto flex h-10 w-[min(520px,100%)] items-center gap-2.5 rounded-full pr-2 pl-3.5 text-[13px] text-muted-foreground transition-[color,transform] duration-150 hover:-translate-y-px hover:text-foreground"
    >
      {sending ? (
        <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />
      ) : (
        <Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
      )}
      <span className="min-w-0 flex-1 truncate text-left">{sending ? "Drafting changes…" : label}</span>
      {pending && !sending && (
        <span className="flex shrink-0 items-center gap-1 text-xs text-primary">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden /> Draft ready
        </span>
      )}
      <span className="flex shrink-0 gap-0.5" aria-hidden>
        <Kbd>Ctrl</Kbd>
        <Kbd>K</Kbd>
      </span>
    </button>
  );
}

/**
 * The AI experience of a module page: the command pill and the draft review
 * bar at the bottom, and the AI panel, a drawer that slides in from the right
 * over the module (Esc or × closes it; history and the typed draft are kept).
 */
export function AiDock() {
  const open = useUi((s) => s.chatOpen);
  const viewer = useWorkspace((s) => s.role === "viewer");

  return (
    <>
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-4 z-20 flex flex-col items-center gap-2 px-4",
          // Centre the review bar in the space the open AI drawer leaves free.
          open && !viewer && "md:pr-[424px]",
        )}
      >
        <DraftBar />
        {!open && !viewer && <CommandPill />}
      </div>
      {!viewer && (
        <aside
          id="ai-panel"
          role="dialog"
          aria-label="Archly AI"
          aria-modal={false}
          data-ai-surface
          inert={!open}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            useUi.getState().closeChat();
          }}
          className={cn(
            "surface-float absolute top-2 right-2 bottom-2 z-30 flex w-[min(400px,calc(100%-16px))] flex-col overflow-hidden bg-card transition-[transform,opacity] duration-200 ease-out",
            open ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-6 opacity-0",
          )}
        >
          <ChatPanel />
        </aside>
      )}
    </>
  );
}
