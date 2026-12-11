"use client";

import { ArrowUp, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";

/**
 * Compact "Ask AI to change…" input at the bottom of the main content. It sends
 * to the module's chat, which opens only to show the reply; focus stays here.
 * Hidden while the chat is open (its own input is right there).
 */
export function AskAiBar({ floating }: { floating?: boolean }) {
  const chatOpen = useUi((s) => s.chatOpen);
  const viewer = useWorkspace((s) => s.role === "viewer");
  const sending = useChat((s) => s.sending);
  const [text, setText] = useState("");
  if (chatOpen || viewer) return null;

  return (
    <div
      className={cn(
        floating ? "pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-24" : "shrink-0 px-6 py-3",
      )}
    >
      <form
        className={cn(
          "pointer-events-auto relative mx-auto w-full max-w-xl",
          floating && "rounded-lg shadow-md",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || sending) return;
          void useChat.getState().send(text);
          setText("");
        }}
      >
        <Sparkles className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-primary" aria-hidden />
        <input
          aria-label="Ask AI to change this module"
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask AI to change…"
          className={cn(
            "h-9 w-full rounded-lg border border-input bg-card pr-10 pl-9 text-sm outline-none",
            "placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring",
          )}
        />
        <Button
          type="submit"
          size="icon-sm"
          aria-label="Send to AI"
          disabled={!text.trim() || sending}
          className="absolute top-1/2 right-1 -translate-y-1/2"
        >
          <ArrowUp />
        </Button>
      </form>
    </div>
  );
}
