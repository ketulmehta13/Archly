import { create } from "zustand";
import { persist } from "zustand/middleware";
import { guardedLocalStorage } from "@/lib/storage";
import { describeOp } from "@/core/ops/describe";
import type { OpError, OpWarning } from "@/core/ops/issues";
import { opsSchema } from "@/core/ops/types";
import type { Op } from "@/core/ops/types";
import { runOps } from "@/lib/run-ops";
import { useWorkspace } from "./workspace";

/**
 * AI chat state. Drafts returned by the server are validated but never applied
 * automatically: the user approves (or discards) each one.
 */

export type DraftStatus = "pending" | "applied" | "discarded" | "superseded";

export interface ChatDraft {
  ops: Op[];
  warnings: OpWarning[];
  status: DraftStatus;
  attempts: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  draft?: ChatDraft;
  error?: { message: string; errors?: OpError[] };
  provider?: string;
}

interface ChatState {
  messages: ChatMessage[];
  sending: boolean;
  /** Message whose draft is previewed on the canvas. */
  reviewing: string | null;
  /** Indexes of ops the user unticked in the reviewed draft. */
  excluded: number[];
  startReview: (id: string) => void;
  exitReview: () => void;
  toggleOp: (index: number) => void;
  send: (text: string) => Promise<void>;
  /** Applies a pending draft as one undoable step. Returns true on success. */
  apply: (id: string) => boolean;
  discard: (id: string) => void;
  clear: () => void;
}

const MAX_MESSAGES = 60;

/** The draft ops the user kept ticked. */
export function selectedOps(draft: ChatDraft, excluded: number[]): Op[] {
  return excluded.length ? draft.ops.filter((_, i) => !excluded.includes(i)) : draft.ops;
}
const HISTORY_TURNS = 10;

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());

/** Turns past messages into model context (replies plus what happened to their ops). */
export function toHistory(messages: ChatMessage[]): { role: "user" | "assistant"; content: string }[] {
  return messages
    .filter((m) => !m.error)
    .slice(-HISTORY_TURNS)
    .map((m) => {
      if (m.role === "user" || !m.draft?.ops.length) return { role: m.role, content: m.content.slice(0, 4000) };
      const ops = m.draft.ops.map((o) => `- ${describeOp(o)}`).join("\n");
      return {
        role: "assistant" as const,
        content: `${m.content}\n[Proposed ops, ${m.draft.status} by the user:\n${ops}]`.slice(0, 8000),
      };
    });
}

interface DraftResponse {
  ok?: boolean;
  reply?: string;
  ops?: unknown;
  warnings?: OpWarning[];
  errors?: OpError[];
  error?: string;
  attempts?: number;
  provider?: string;
}

const isMessage = (m: unknown): m is ChatMessage =>
  typeof m === "object" &&
  m !== null &&
  typeof (m as ChatMessage).id === "string" &&
  ((m as ChatMessage).role === "user" || (m as ChatMessage).role === "assistant") &&
  typeof (m as ChatMessage).content === "string";

export const useChat = create<ChatState>()(
  persist(
    (set, get) => {
      const patch = (id: string, fn: (m: ChatMessage) => ChatMessage) =>
        set((s) => ({ messages: s.messages.map((m) => (m.id === id ? fn(m) : m)) }));

      return {
        messages: [],
        sending: false,
        reviewing: null,
        excluded: [],

        startReview: (id) => set({ reviewing: id, excluded: [] }),
        exitReview: () => set({ reviewing: null, excluded: [] }),
        toggleOp: (index) =>
          set((s) => ({
            excluded: s.excluded.includes(index) ? s.excluded.filter((i) => i !== index) : [...s.excluded, index],
          })),

        send: async (text) => {
          const message = text.trim();
          if (!message || get().sending) return;
          const history = toHistory(get().messages);
          const user: ChatMessage = { id: newId(), role: "user", content: message, createdAt: Date.now() };
          set((s) => ({ messages: [...s.messages, user].slice(-MAX_MESSAGES), sending: true }));

          let reply: ChatMessage;
          try {
            const res = await fetch("/api/ai/draft", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ schema: useWorkspace.getState().schema, message, history }),
            });
            const data = (await res.json().catch(() => ({}))) as DraftResponse;
            const ops = opsSchema.safeParse(data.ops ?? []);
            if (res.ok && data.ok && ops.success) {
              reply = {
                id: newId(),
                role: "assistant",
                content: data.reply ?? "",
                createdAt: Date.now(),
                provider: data.provider,
                draft: ops.data.length
                  ? { ops: ops.data, warnings: data.warnings ?? [], status: "pending", attempts: data.attempts ?? 1 }
                  : undefined,
              };
            } else {
              reply = {
                id: newId(),
                role: "assistant",
                content: data.reply ?? "",
                createdAt: Date.now(),
                provider: data.provider,
                error: { message: data.error ?? `Request failed (${res.status}).`, errors: data.errors },
              };
            }
          } catch {
            reply = {
              id: newId(),
              role: "assistant",
              content: "",
              createdAt: Date.now(),
              error: { message: "Couldn't reach the server. Check your connection and try again." },
            };
          }

          set((s) => ({
            sending: false,
            ...(reply.draft ? { reviewing: reply.id, excluded: [] } : {}),
            messages: [
              // A new draft supersedes any older one still awaiting review.
              ...s.messages.map((m) =>
                reply.draft && m.draft?.status === "pending"
                  ? { ...m, draft: { ...m.draft, status: "superseded" as const } }
                  : m,
              ),
              reply,
            ].slice(-MAX_MESSAGES),
          }));
        },

        apply: (id) => {
          const messages = get().messages;
          const idx = messages.findIndex((m) => m.id === id);
          const msg = messages[idx];
          if (!msg?.draft || msg.draft.status !== "pending") return false;
          const request = messages.slice(0, idx).findLast((m) => m.role === "user")?.content ?? "AI draft";
          const label = `AI: ${request.length > 48 ? `${request.slice(0, 47)}…` : request}`;
          const ops = selectedOps(msg.draft, get().reviewing === id ? get().excluded : []);
          if (ops.length === 0 || !runOps(ops, label)) return false;
          useWorkspace.getState().saveVersion(label, "ai", ops);
          patch(id, (m) => ({ ...m, draft: m.draft && { ...m.draft, status: "applied" } }));
          if (get().reviewing === id) set({ reviewing: null, excluded: [] });
          return true;
        },

        discard: (id) => {
          patch(id, (m) => ({ ...m, draft: m.draft && { ...m.draft, status: "discarded" } }));
          if (get().reviewing === id) set({ reviewing: null, excluded: [] });
        },

        clear: () => set({ messages: [], reviewing: null, excluded: [] }),
      };
    },
    {
      name: "draftdb:try:chat",
      version: 1,
      storage: guardedLocalStorage((): boolean => useChat.persist.hasHydrated()),
      skipHydration: true,
      partialize: (s) => ({ messages: s.messages }),
      merge: (persisted, current) => {
        const p = persisted as { messages?: unknown } | undefined;
        if (!Array.isArray(p?.messages)) return current;
        // Pending drafts survive reloads: applying re-validates against the current schema.
        return { ...current, messages: p.messages.filter(isMessage) };
      },
    },
  ),
);
