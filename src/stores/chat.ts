import { create } from "zustand";
import { persist } from "zustand/middleware";
import { guardedLocalStorage } from "@/lib/storage";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { OpError, OpWarning } from "@/core/ops/issues";
import { specOpsSchema } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { draftLabel, toHistory } from "@/lib/chat-history";
import type { ChatDraft, ChatMessage } from "@/lib/chat-history";
import { applyDraftRemote } from "@/lib/project-actions";
import { api, isPlanLimit } from "@/lib/project-api";
import { flush } from "@/lib/project-sync";
import { runOps } from "@/lib/run-ops";
import type { ModuleId } from "@/core/modules/common";
import { useUi } from "./ui";
import { useWorkspace } from "./workspace";

export type { ChatDraft, ChatMessage } from "@/lib/chat-history";

/**
 * AI chat state. Drafts returned by the server are validated but never applied
 * automatically: the user approves (or discards) each one.
 */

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
  /** Sends a request. `focus` (a table name) limits the draft to that table. */
  send: (text: string, focus?: string) => Promise<void>;
  /** Applies a pending draft as one undoable step. Resolves true on success. */
  apply: (id: string) => Promise<boolean>;
  discard: (id: string) => void;
  clear: () => void;
  /** Replaces the conversation (server project chat). */
  load: (messages: ChatMessage[]) => void;
}

const MAX_MESSAGES = 60;

/** Each module has its own conversation; untagged (older) messages are database chat. */
export const inModule = (module: ModuleId) => (m: ChatMessage) => (m.module ?? "database") === module;
const tag = (module: ModuleId) => (module === "database" ? {} : { module });

/** The draft ops the user kept ticked. */
export function selectedOps(draft: ChatDraft, excluded: number[]): SpecOp[] {
  return excluded.length ? draft.ops.filter((_, i) => !excluded.includes(i)) : draft.ops;
}
const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());

interface DraftResponse {
  ok?: boolean;
  reply?: string;
  ops?: unknown;
  warnings?: OpWarning[];
  errors?: OpError[];
  error?: string;
  attempts?: number;
  provider?: string;
  notice?: string;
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

      const finish = (reply: ChatMessage) =>
        set((s) => ({
          sending: false,
          ...(reply.draft ? { reviewing: reply.id, excluded: [] } : {}),
          messages: [
            // A new draft supersedes any older one still awaiting review.
            ...s.messages.map((m) =>
              reply.draft && m.draft?.status === "pending" && inModule(reply.module ?? "database")(m)
                ? { ...m, draft: { ...m.draft, status: "superseded" as const } }
                : m,
            ),
            reply,
          ].slice(-MAX_MESSAGES),
        }));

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

        send: async (text, focus) => {
          const message = text.trim();
          if (!message || get().sending) return;
          const module = useUi.getState().module;
          // Requests sent from a button elsewhere (Fix with AI, Ask AI…) open the chat to show the reply.
          if (!useUi.getState().chatOpen || useUi.getState().chatMode !== "draft")
            useUi.setState({ chatOpen: true, chatMode: "draft" });
          const history = toHistory(get().messages.filter(inModule(module)));
          const user: ChatMessage = { id: newId(), role: "user", content: message, createdAt: Date.now(), ...tag(module) };
          set((s) => ({ messages: [...s.messages, user].slice(-MAX_MESSAGES), sending: true }));

          let reply: ChatMessage;
          const projectId = useWorkspace.getState().projectId;
          if (projectId) {
            try {
              await flush(); // the server drafts against the saved working copy
              const r = await api.draft(projectId, message, focus, module);
              reply = r.notice ? { ...r.assistant, notice: r.notice } : r.assistant;
              set((s) => ({ messages: s.messages.map((m) => (m.id === user.id ? r.user : m)) }));
            } catch (e) {
              reply = {
                id: newId(),
                role: "assistant",
                content: "",
                createdAt: Date.now(),
                ...tag(module),
                error: {
                  message: e instanceof Error ? e.message : "Something went wrong.",
                  ...(isPlanLimit(e) ? { upgrade: true } : {}),
                },
              };
            }
            finish(reply);
            return;
          }
          try {
            const res = await fetch("/api/ai/draft", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                schema: useWorkspace.getState().schema,
                message,
                history,
                focus,
                // The database agent also gets the spec, for the requirements behind its tables.
                ...(module === "database" ? {} : { module }),
                spec: useWorkspace.getState().extras,
              }),
            });
            const data = (await res.json().catch(() => ({}))) as DraftResponse;
            const ops = specOpsSchema.safeParse(data.ops ?? []);
            if (res.ok && data.ok && ops.success) {
              reply = {
                id: newId(),
                role: "assistant",
                content: data.reply ?? "",
                createdAt: Date.now(),
                provider: data.provider,
                ...tag(module),
                ...(data.notice ? { notice: data.notice } : {}),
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
                ...tag(module),
                ...(data.notice ? { notice: data.notice } : {}),
                error: { message: data.error ?? `Request failed (${res.status}).`, errors: data.errors },
              };
            }
          } catch {
            reply = {
              id: newId(),
              role: "assistant",
              content: "",
              createdAt: Date.now(),
              ...tag(module),
              error: { message: "Couldn't reach the server. Check your connection and try again." },
            };
          }

          finish(reply);
        },

        apply: async (id) => {
          const messages = get().messages;
          const idx = messages.findIndex((m) => m.id === id);
          const msg = messages[idx];
          if (!msg?.draft || msg.draft.status !== "pending" || get().sending) return false;
          const label = draftLabel(messages.slice(0, idx).findLast((m) => m.role === "user")?.content);
          const ops = selectedOps(msg.draft, get().reviewing === id ? get().excluded : []);
          if (ops.length === 0) return false;
          if (useWorkspace.getState().projectId) {
            set({ sending: true });
            const ok = await applyDraftRemote(id, ops, label);
            set({ sending: false });
            if (!ok) return false;
          } else {
            if (!runOps(ops, label)) return false;
            useWorkspace.getState().saveVersion(label, "ai", ops);
          }
          patch(id, (m) => ({ ...m, draft: m.draft && { ...m.draft, status: "applied" } }));
          if (get().reviewing === id) set({ reviewing: null, excluded: [] });
          return true;
        },

        discard: (id) => {
          patch(id, (m) => ({ ...m, draft: m.draft && { ...m.draft, status: "discarded" } }));
          if (get().reviewing === id) set({ reviewing: null, excluded: [] });
          const projectId = useWorkspace.getState().projectId;
          if (projectId) void api.discardDraft(projectId, id).catch(() => undefined);
        },

        clear: () => {
          set({ messages: [], reviewing: null, excluded: [] });
          const projectId = useWorkspace.getState().projectId;
          if (projectId) void api.clearMessages(projectId).catch(() => undefined);
        },

        load: (messages) => set({ messages: messages.filter(isMessage), reviewing: null, excluded: [], sending: false }),
      };


    },
    {
      name: STORAGE_KEYS.tryChat,
      version: 1,
      // Project chats live on the server; only the /try conversation is kept locally.
      storage: guardedLocalStorage(
        (): boolean => useChat.persist.hasHydrated() && useWorkspace.getState().projectId === null,
      ),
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
