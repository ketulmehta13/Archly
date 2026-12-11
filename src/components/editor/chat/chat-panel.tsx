"use client";

import { AlertCircle, ArrowUp, Crosshair, Loader2, PanelLeftClose, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/fields";
import { Tooltip } from "@/components/ui/overlays";
import { CHAT_COPY } from "@/lib/module-copy";
import { cn } from "@/lib/utils";
import { inModule, useChat } from "@/stores/chat";
import type { ChatMessage } from "@/stores/chat";
import { useWorkspace } from "@/stores/workspace";
import { useUi } from "@/stores/ui";
import { AskPanel } from "./ask-panel";
import { BudgetNotice } from "./budget-notice";
import { DraftCard } from "./draft-card";

function Message({ m }: { m: ChatMessage }) {
  if (m.role === "user")
    return (
      <div className="ml-8 self-end rounded-lg rounded-br-sm bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground">
        {m.content}
      </div>
    );

  return (
    <div className="mr-4 text-sm">
      {m.notice && <BudgetNotice text={m.notice} />}
      {m.content && <p className="whitespace-pre-wrap">{m.content}</p>}
      {m.error && (
        <div className="mt-1 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs">
          <p className="flex items-center gap-1.5 font-medium text-destructive">
            <AlertCircle className="size-3.5" aria-hidden /> {m.error.message}
          </p>
          {m.error.errors && m.error.errors.length > 0 && (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-muted-foreground">
              {m.error.errors.slice(0, 5).map((e, i) => (
                <li key={i}>{e.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {m.draft && <DraftCard messageId={m.id} draft={m.draft} />}
    </div>
  );
}

export function ChatPanel() {
  const allMessages = useChat((s) => s.messages);
  const module = useUi((s) => s.module);
  const messages = useMemo(() => allMessages.filter(inModule(module)), [allMessages, module]);
  const copy = CHAT_COPY[module];
  const isDatabase = module === "database";
  const sending = useChat((s) => s.sending);
  const send = useChat((s) => s.send);
  const clear = useChat((s) => s.clear);
  const chatMode = useUi((s) => s.chatMode);
  // "Ask SQL" only exists for the database.
  const mode = isDatabase ? chatMode : "draft";
  const setMode = useUi((s) => s.setChatMode);
  const closeChat = useUi((s) => s.closeChat);
  const chatFocus = useUi((s) => s.chatFocus);
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastReply = messages.findLast((m) => m.role === "assistant");
  const mock = lastReply?.provider === "mock";
  const selectedTableName = useWorkspace((s) =>
    s.selection?.kind === "table" ? s.schema.tables.find((t) => t.id === s.selection?.id)?.name : undefined,
  );
  const selectedTable = isDatabase ? selectedTableName : undefined;
  // Selecting a table scopes the chat to it, unless the user widened the scope for that table.
  const [unscoped, setUnscoped] = useState<string | null>(null);
  const focus = selectedTable && unscoped !== selectedTable ? selectedTable : undefined;

  useEffect(() => {
    listRef.current?.scrollTo({
      top: listRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages.length, sending]);

  // Opening the chat (✨ or Ctrl/⌘ K) moves keyboard focus into it.
  useEffect(() => {
    if (chatFocus > 0) inputRef.current?.focus();
  }, [chatFocus]);

  const submit = (value = text, scope = focus) => {
    if (!value.trim() || sending) return;
    setText("");
    void send(value, scope);
    inputRef.current?.focus();
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <Sparkles className="size-4 text-primary" aria-hidden />
        <h2 className="sr-only">AI assistant</h2>
        <div role="tablist" aria-label="AI mode" className="flex rounded-md bg-muted p-0.5 text-xs font-medium">
          {(
            [
              ["draft", "Draft changes"],
              ["ask", "Ask SQL"],
            ] as const
          )
            .filter(([id]) => isDatabase || id === "draft")
            .map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              onClick={() => setMode(id)}
              className={cn(
                "rounded px-2 py-1 transition-colors",
                mode === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {mock && (
          <span
            className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground uppercase"
            title={lastReply?.notice ?? "No API key configured: using the offline rule-based drafter"}
          >
            Mock
          </span>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {mode === "draft" && messages.length > 0 && (
            <Tooltip content="Clear conversation">
              <Button variant="ghost" size="icon-sm" aria-label="Clear conversation" onClick={clear}>
                <Trash2 />
              </Button>
            </Tooltip>
          )}
          <Tooltip content="Close chat (Esc)">
            <Button variant="ghost" size="icon-sm" aria-label="Close chat" onClick={closeChat}>
              <PanelLeftClose />
            </Button>
          </Tooltip>
        </div>
      </div>

      {mode === "ask" ? (
        <AskPanel />
      ) : (
        <>
          <div
            ref={listRef}
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-4"
            aria-live="polite"
          >
            {messages.length === 0 && (
              <div className="text-sm text-muted-foreground">
                <p>{copy.intro}</p>
                <div className="mt-4 flex flex-col gap-2">
                  {copy.suggestions.slice(0, 3).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => submit(s, undefined)}
                      className="rounded-lg border bg-background px-3 py-2 text-left text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-muted"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => (
              <Message key={m.id} m={m} />
            ))}
            {sending && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Drafting changes…
              </p>
            )}
          </div>

          <form
            className="shrink-0 border-t p-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {selectedTable && (
              <div className="mb-2 flex items-center gap-1.5 text-xs">
                {focus ? (
                  <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-primary/40 bg-primary/5 py-0.5 pr-0.5 pl-1.5 text-primary">
                    <Crosshair className="size-3 shrink-0" aria-hidden />
                    <span className="truncate">
                      Only <span className="font-mono">{focus}</span>
                    </span>
                    <button
                      type="button"
                      aria-label="Edit the whole schema instead"
                      title="Edit the whole schema instead"
                      onClick={() => setUnscoped(focus)}
                      className="rounded p-0.5 hover:bg-primary/10"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setUnscoped(null)}
                    className="inline-flex items-center gap-1 rounded-md border border-dashed px-1.5 py-0.5 text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  >
                    <Crosshair className="size-3" aria-hidden /> Limit to{" "}
                    <span className="font-mono">{selectedTable}</span>
                  </button>
                )}
              </div>
            )}
            <div className="relative">
              <textarea
                ref={inputRef}
                aria-label={copy.inputLabel}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    submit();
                  }
                }}
                maxLength={2000}
                rows={3}
                placeholder={
                  focus ? `e.g. Add a status column to ${focus}` : copy.placeholder
                }
                className={cn(
                  "w-full resize-none rounded-lg border border-input bg-background px-3 py-2 pr-11 text-sm outline-none",
                  "placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring",
                )}
              />
              <Button
                type="submit"
                size="icon-sm"
                aria-label="Send"
                disabled={!text.trim() || sending}
                className="absolute right-2 bottom-2.5"
              >
                <ArrowUp />
              </Button>
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              <Kbd>Enter</Kbd> to send · <Kbd>Shift</Kbd> <Kbd>Enter</Kbd> for a new line
            </p>
          </form>
        </>
      )}
    </div>
  );
}
