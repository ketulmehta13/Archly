"use client";

import { AlertCircle, ArrowUp, Check, Crosshair, Loader2, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/fields";
import { Tooltip } from "@/components/ui/overlays";
import { MODULE_LABEL } from "@/core/modules/common";
import { CHAT_COPY } from "@/lib/module-copy";
import { UPGRADE_URL } from "@/lib/project-api";
import { cn } from "@/lib/utils";
import { inModule, useChat } from "@/stores/chat";
import type { ChatMessage } from "@/stores/chat";
import { useWorkspace } from "@/stores/workspace";
import { useUi } from "@/stores/ui";
import { AskPanel } from "./ask-panel";
import { BudgetNotice } from "./budget-notice";
import { DraftCard } from "./draft-card";

/** A reply's text, kept to a short summary (the draft card lists the changes). */
function ReplyText({ text }: { text: string }) {
  const [full, setFull] = useState(false);
  const long = text.length > 220;
  return (
    <div>
      <p className={cn("whitespace-pre-wrap", long && !full && "line-clamp-3")}>{text}</p>
      {long && (
        <button type="button" onClick={() => setFull(!full)} className="mt-0.5 text-xs text-muted-foreground hover:text-foreground">
          {full ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function Message({ m }: { m: ChatMessage }) {
  if (m.role === "user")
    return (
      <div className="ml-10 self-end rounded-xl rounded-br-sm bg-primary px-3 py-2 text-[13px] whitespace-pre-wrap text-primary-foreground">
        {m.content}
      </div>
    );

  return (
    <div className="mr-2 text-[13px]">
      {m.notice && <BudgetNotice text={m.notice} />}
      {m.content && <ReplyText text={m.content} />}
      {m.error && (
        <div className="mt-1 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
          <p className="flex items-center gap-1.5 font-medium text-destructive">
            <AlertCircle className="size-3.5" aria-hidden /> {m.error.message}
          </p>
          {m.error.upgrade && (
            <a href={UPGRADE_URL} className="mt-1 inline-block font-medium text-primary hover:underline">
              See plans and upgrade
            </a>
          )}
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

const STEPS = ["Reading spec", "Drafting changes", "Validating"] as const;

/**
 * Live progress while a draft is on its way. The server reads the spec,
 * drafts, then validates (retrying quietly if the draft doesn't apply), so the
 * steps advance with time and finish when the reply arrives.
 */
function DraftProgress() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = [window.setTimeout(() => setStep(1), 700), window.setTimeout(() => setStep(2), 4500)];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);
  return (
    <ol className="flex flex-col gap-1.5 text-xs" aria-label="Drafting progress">
      {STEPS.map((label, i) => (
        <li key={label} className={cn("flex items-center gap-2 transition-opacity duration-200", i > step && "opacity-40")}>
          {i < step ? (
            <Check className="size-3.5 text-added" aria-hidden />
          ) : i === step ? (
            <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden />
          ) : (
            <span className="mx-[3px] size-2 rounded-full border border-muted-foreground/40" aria-hidden />
          )}
          <span className={i === step ? "text-foreground" : "text-muted-foreground"}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

/** The AI conversation, shown in the panel opened from the command bar. */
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
  const aiContext = useUi((s) => s.aiContext);
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastReply = messages.findLast((m) => m.role === "assistant");
  const mock = lastReply?.provider === "mock";
  const selectedTableName = useWorkspace((s) =>
    s.selection?.kind === "table" ? s.schema.tables.find((t) => t.id === s.selection?.id)?.name : undefined,
  );
  // What the AI will change: the selected table (database) or the item open in a drawer.
  const target = isDatabase
    ? selectedTableName
      ? { kind: "Table", label: selectedTableName }
      : null
    : aiContext;
  // The user can widen the scope back to the whole module.
  const [unscoped, setUnscoped] = useState<string | null>(null);
  const scoped = target && unscoped !== target.label ? target : null;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, sending]);

  // Opening the panel (command bar or Ctrl/⌘ K) moves keyboard focus into it.
  useEffect(() => {
    if (chatFocus > 0) inputRef.current?.focus();
  }, [chatFocus]);

  const submit = (value = text, withScope = true) => {
    if (!value.trim() || sending) return;
    setText("");
    const scope = withScope ? scoped : null;
    // Database drafts can be limited to a table; other modules get the item named in the request.
    if (isDatabase) void send(value, scope?.label);
    else void send(scope ? `${scope.kind} ${scope.label}: ${value}` : value);
    inputRef.current?.focus();
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <Sparkles className="size-4 text-primary" aria-hidden />
        <h2 className="text-[13px] font-semibold">Archly AI</h2>
        {isDatabase && (
          <div role="tablist" aria-label="AI mode" className="flex rounded-md bg-muted p-0.5 text-[11px] font-medium">
            {(
              [
                ["draft", "Draft"],
                ["ask", "Ask SQL"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                onClick={() => setMode(id)}
                className={cn(
                  "rounded px-2 py-0.5 transition-colors",
                  mode === id ? "bg-card text-foreground shadow-surface" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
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
              <Button variant="ghost" size="icon-sm" aria-label="Clear conversation" onClick={clear} className="text-muted-foreground">
                <Trash2 />
              </Button>
            </Tooltip>
          )}
          <Tooltip content="Close (Esc)">
            <Button variant="ghost" size="icon-sm" aria-label="Close AI panel" onClick={closeChat} className="text-muted-foreground">
              <X />
            </Button>
          </Tooltip>
        </div>
      </div>

      {mode === "ask" ? (
        <AskPanel />
      ) : (
        <>
          <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-4" aria-live="polite">
            {messages.length === 0 && !sending && (
              <p className="m-auto max-w-64 text-center text-[13px] text-muted-foreground">{copy.intro}</p>
            )}
            {messages.map((m) => (
              <Message key={m.id} m={m} />
            ))}
            {sending && <DraftProgress />}
          </div>

          <form
            className="shrink-0 border-t p-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {messages.length === 0 && !sending && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {copy.suggestions.slice(0, 3).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submit(s, false)}
                    className="max-w-full truncate rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            <div className="rounded-lg border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
              <div className="flex items-center gap-1.5 px-2 pt-2 text-xs">
                {scoped ? (
                  <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-primary/10 py-0.5 pr-0.5 pl-1.5 text-primary">
                    <Crosshair className="size-3 shrink-0" aria-hidden />
                    <span className="truncate">
                      {scoped.kind}: <span className="font-mono">{scoped.label}</span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Change the whole ${MODULE_LABEL[module]} module instead`}
                      title="Change the whole module instead"
                      onClick={() => setUnscoped(scoped.label)}
                      className="rounded p-0.5 hover:bg-primary/15"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">
                    {MODULE_LABEL[module]} module
                    {target && (
                      <button type="button" onClick={() => setUnscoped(null)} className="ml-1 text-primary hover:underline">
                        limit to {target.label}
                      </button>
                    )}
                  </span>
                )}
              </div>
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
                  placeholder={copy.placeholder}
                  className="w-full resize-none bg-transparent px-3 py-2 pr-11 text-[13px] outline-none placeholder:text-muted-foreground/60"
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
