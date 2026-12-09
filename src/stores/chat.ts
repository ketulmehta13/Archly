import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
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
  send: (text: string) => Promise<void>;
  /** Applies a pending draft as one undoable step. Returns true on success. */
  apply: (id: string) => boolean;
  discard: (id: string) => void;
  clear: () => void;
}

const MAX_MESSAGES = 60;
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
          if (!runOps(msg.draft.ops, label)) return false;
          // New tables would land off-screen: re-run layout (which also fits the view).
          if (msg.draft.ops.some((o) => o.op === "addTable")) useWorkspace.getState().requestLayout();
          patch(id, (m) => ({ ...m, draft: m.draft && { ...m.draft, status: "applied" } }));
          return true;
        },

        discard: (id) => patch(id, (m) => ({ ...m, draft: m.draft && { ...m.draft, status: "discarded" } })),

        clear: () => set({ messages: [] }),
      };
    },
    {
      name: "draftdb:try:chat",
      version: 1,
      storage: createJSONStorage(() => localStorage),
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
