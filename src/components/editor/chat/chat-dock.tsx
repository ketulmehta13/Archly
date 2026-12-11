"use client";

import { Sparkles } from "lucide-react";
import type { KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/fields";
import { Tooltip } from "@/components/ui/overlays";
import { cn } from "@/lib/utils";
import { inModule, useChat } from "@/stores/chat";
import { CHAT_TOGGLE_ID, useUi } from "@/stores/ui";
import { ChatPanel } from "./chat-panel";

/** True while a draft of the current module waits for review. */
export function usePendingDraft() {
  const module = useUi((s) => s.module);
  return useChat((s) => s.messages.some((m) => m.draft?.status === "pending" && inModule(module)(m)));
}

/**
 * The AI chat dock on the left edge: a ✨ button that opens the chat as a
 * slide-in panel. From 1280px up the panel pushes the content aside; below that
 * it opens as an overlay drawer. The panel stays mounted (inert) while closed,
 * so the conversation and the typed message are kept.
 */
export function ChatDock() {
  const open = useUi((s) => s.chatOpen);
  const toggleChat = useUi((s) => s.toggleChat);
  const closeChat = useUi((s) => s.closeChat);
  const pending = usePendingDraft();
  const badge = pending && !open;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
    e.stopPropagation();
    closeChat();
  };

  return (
    <div className="relative z-20 flex h-full shrink-0">
      <div className="flex w-11 shrink-0 flex-col items-center border-r bg-card py-2">
        <Tooltip
          side="right"
          content={
            <>
              Ask AI
              <span className="flex gap-0.5">
                <Kbd>Ctrl/⌘</Kbd>
                <Kbd>K</Kbd>
              </span>
            </>
          }
        >
          <Button
            id={CHAT_TOGGLE_ID}
            variant="ghost"
            size="icon"
            aria-label={badge ? "Ask AI (Ctrl/⌘ K), a draft is ready to review" : "Ask AI (Ctrl/⌘ K)"}
            aria-expanded={open}
            aria-controls="ai-chat-panel"
            onClick={toggleChat}
            className={cn("relative", open && "bg-accent text-accent-foreground")}
          >
            <Sparkles className="text-primary" />
            {badge && (
              <span
                className="absolute top-1 right-1 size-2 rounded-full bg-primary ring-2 ring-card"
                aria-hidden
              />
            )}
          </Button>
        </Tooltip>
      </div>

      {/* Below 1280px the open chat overlays the content: clicking outside closes it. */}
      {open && (
        <div
          className="absolute top-0 left-full h-full w-screen bg-foreground/5 xl:hidden"
          onClick={closeChat}
          aria-hidden
        />
      )}

      <aside
        id="ai-chat-panel"
        aria-label="AI chat"
        inert={!open}
        onKeyDown={onKeyDown}
        className={cn(
          "overflow-hidden bg-card ease-out motion-safe:duration-200",
          "xl:h-full xl:motion-safe:transition-[width]",
          open ? "xl:w-[360px] xl:border-r" : "xl:w-0",
          "max-xl:absolute max-xl:inset-y-0 max-xl:left-full max-xl:w-[min(360px,calc(100vw-2.75rem))] max-xl:border-r max-xl:shadow-xl",
          "max-xl:motion-safe:transition-[transform,opacity,visibility]",
          open ? "max-xl:translate-x-0" : "max-xl:invisible max-xl:-translate-x-3 max-xl:opacity-0",
        )}
      >
        <div className="h-full w-[360px] max-xl:w-full">
          <ChatPanel />
        </div>
      </aside>
    </div>
  );
}
