"use client";

import { AlertCircle, ArrowUp, Check, Copy, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/fields";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/stores/workspace";
import { BudgetNotice } from "./budget-notice";

/** One question and its answer. Kept in memory only: answers are cheap to regenerate. */
interface AskEntry {
  id: number;
  question: string;
  sql?: string;
  explanation?: string;
  notice?: string;
  error?: { message: string; problems?: string[] };
  pending?: boolean;
}

interface AskState {
  entries: AskEntry[];
  ask: (question: string) => Promise<void>;
}

let nextId = 1;

export const useAsk = create<AskState>()((set, get) => ({
  entries: [],
  ask: async (question) => {
    const q = question.trim();
    if (!q || get().entries.some((e) => e.pending)) return;
    const id = nextId++;
    const patch = (p: Partial<AskEntry>) =>
      set((s) => ({
        entries: s.entries.map((e) => (e.id === id ? { ...e, ...p, pending: false } : e)),
      }));
    set((s) => ({
      entries: [...s.entries, { id, question: q, pending: true }].slice(-30),
    }));
    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          schema: useWorkspace.getState().schema,
          question: q,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sql?: string;
        explanation?: string;
        notice?: string;
        error?: string;
        problems?: string[];
      };
      if (res.ok && data.ok && data.sql) patch({ sql: data.sql, explanation: data.explanation, notice: data.notice });
      else
        patch({
          error: {
            message: data.error ?? `Request failed (${res.status}).`,
            problems: data.problems,
          },
        });
    } catch {
      patch({
        error: {
          message: "Couldn't reach the server. Check your connection and try again.",
        },
      });
    }
  },
}));

const EXAMPLES = ["How many orders does each user have?", "Latest 10 users", "Products that were never ordered"];

function SqlBlock({ sql }: { sql: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy to the clipboard");
    }
  };
  return (
    <div className="relative mt-2 rounded-lg border bg-muted/40">
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Copy SQL"
        className="absolute top-1 right-1"
        onClick={() => void copy()}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
      <pre className="overflow-x-auto p-3 pr-10 font-mono text-xs leading-relaxed whitespace-pre-wrap">{sql}</pre>
    </div>
  );
}

export function AskPanel() {
  const entries = useAsk((s) => s.entries);
  const ask = useAsk((s) => s.ask);
  const busy = entries.some((e) => e.pending);
  const tables = useWorkspace((s) => s.schema.tables.length);
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({
      top: listRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [entries]);

  const submit = (value = text) => {
    if (!value.trim() || busy) return;
    setText("");
    void ask(value);
  };

  return (
    <>
      <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-4" aria-live="polite">
        {entries.length === 0 && (
          <div className="text-sm text-muted-foreground">
            <p>
              Ask a question in plain English and get a SQL query written against this schema. Queries are read-only and
              never run here.
            </p>
            {tables > 0 && (
              <div className="mt-4 flex flex-col gap-2">
                {EXAMPLES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submit(s)}
                    className="rounded-lg border bg-background px-3 py-2 text-left text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-muted"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {entries.map((e) => (
          <div key={e.id} className="flex flex-col gap-2">
            <div className="ml-8 self-end rounded-lg rounded-br-sm bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground">
              {e.question}
            </div>
            {e.pending && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Writing SQL…
              </p>
            )}
            {e.sql && (
              <div className="mr-2 text-sm">
                {e.notice && <BudgetNotice text={e.notice} />}
                {e.explanation && <p>{e.explanation}</p>}
                <SqlBlock sql={e.sql} />
              </div>
            )}
            {e.error && (
              <div className="mr-4 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs">
                <p className="flex items-center gap-1.5 font-medium text-destructive">
                  <AlertCircle className="size-3.5" aria-hidden /> {e.error.message}
                </p>
                {e.error.problems && e.error.problems.length > 0 && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-muted-foreground">
                    {e.error.problems.slice(0, 5).map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <form
        className="shrink-0 border-t p-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          submit();
        }}
      >
        <div className="relative">
          <textarea
            aria-label="Ask a question about the data"
            value={text}
            onChange={(ev) => setText(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" && !ev.shiftKey && !ev.nativeEvent.isComposing) {
                ev.preventDefault();
                submit();
              }
            }}
            disabled={tables === 0}
            maxLength={1000}
            rows={3}
            placeholder={tables === 0 ? "Add some tables first" : "e.g. Top 5 customers by total spend this year"}
            className={cn(
              "w-full resize-none rounded-lg border border-input bg-background px-3 py-2 pr-11 text-sm outline-none",
              "placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
            )}
          />
          <Button
            type="submit"
            size="icon-sm"
            aria-label="Ask"
            disabled={!text.trim() || busy}
            className="absolute right-2 bottom-2.5"
          >
            <ArrowUp />
          </Button>
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          <Kbd>Enter</Kbd> to ask · answers use your current schema
        </p>
      </form>
    </>
  );
}
