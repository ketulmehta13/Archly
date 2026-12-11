import type { ModuleId } from "@/core/modules/common";
import type { OpError, OpWarning } from "@/core/ops/issues";
import { describeSpecOp } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";

/** Chat message shape shared by the client store and the server (project chat). */

export type DraftStatus = "pending" | "applied" | "discarded" | "superseded";

export interface ChatDraft {
  ops: SpecOp[];
  warnings: OpWarning[];
  status: DraftStatus;
  attempts: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  /** Module chat the message belongs to (missing = database). */
  module?: ModuleId;
  content: string;
  createdAt: number;
  draft?: ChatDraft;
  /** `upgrade`: the request hit the plan's monthly AI limit. */
  error?: { message: string; errors?: OpError[]; upgrade?: boolean };
  provider?: string;
  /** Why the answer came from the offline drafter (e.g. the daily AI budget is used up). */
  notice?: string;
}

const HISTORY_TURNS = 10;

/** Turns past messages into model context (replies plus what happened to their ops). */
export function toHistory(messages: ChatMessage[]): { role: "user" | "assistant"; content: string }[] {
  return messages
    .filter((m) => !m.error)
    .slice(-HISTORY_TURNS)
    .map((m) => {
      if (m.role === "user" || !m.draft?.ops.length) return { role: m.role, content: m.content.slice(0, 4000) };
      const ops = m.draft.ops.map((o) => `- ${describeSpecOp(o)}`).join("\n");
      return {
        role: "assistant" as const,
        content: `${m.content}\n[Proposed ops, ${m.draft.status} by the user:\n${ops}]`.slice(0, 8000),
      };
    });
}

/** "AI: <request>" label for the version an applied draft creates. */
export function draftLabel(request: string | undefined): string {
  const r = (request ?? "AI draft").trim() || "AI draft";
  return `AI: ${r.length > 48 ? `${r.slice(0, 47)}…` : r}`;
}
