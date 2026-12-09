import { checkDraft } from "@/core/ops/draft";
import { formatIssuesForLlm } from "@/core/ops/issues";
import type { OpError, OpWarning } from "@/core/ops/issues";
import type { Op } from "@/core/ops/types";
import type { Schema } from "@/core/schema/types";
import { extractJson } from "./json";
import { buildMessages, buildRetryTurn, buildSystemPrompt, draftJsonSchema } from "./prompt";
import type { AiProvider, ChatTurn } from "./types";

/**
 * The AI drafting loop: ask the model for `{ reply, ops }`, validate the ops
 * against the current schema with the same engine the editor uses, and on
 * failure send the exact errors back (up to `maxRetries` times). Nothing is
 * applied here: the caller returns the validated ops for the user to review.
 */

export const DEFAULT_MAX_RETRIES = 2;

export interface DraftRequest {
  provider: AiProvider;
  schema: Schema;
  request: string;
  history?: ChatTurn[];
  maxRetries?: number;
  signal?: AbortSignal;
}

export interface AttemptLog {
  attempt: number;
  ok: boolean;
  /** Problems sent back to the model, when the attempt failed. */
  problems?: string;
}

export type DraftResult =
  | {
      ok: true;
      reply: string;
      ops: Op[];
      warnings: OpWarning[];
      attempts: AttemptLog[];
    }
  | {
      ok: false;
      reply?: string;
      errors: OpError[];
      attempts: AttemptLog[];
    };

export async function draftWithRetry(input: DraftRequest): Promise<DraftResult> {
  const { provider, schema, request } = input;
  const maxRetries = input.maxRetries ?? DEFAULT_MAX_RETRIES;
  const system = buildSystemPrompt(schema.dialect);
  const outputSchema = draftJsonSchema();
  let messages = buildMessages(schema, request, input.history ?? []);
  const attempts: AttemptLog[] = [];
  let lastErrors: OpError[] = [];
  let lastReply: string | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const raw = await provider.complete({
      system,
      messages,
      outputSchema,
      context: { schema, request, attempt },
      signal: input.signal,
    });

    let problems: string;
    const json = extractJson(raw);
    if (!json.ok) {
      problems = json.error;
      lastErrors = [{ opIndex: -1, path: "(root)", code: "INVALID_SHAPE", message: json.error }];
    } else {
      const check = checkDraft(schema, json.value);
      if (check.ok) {
        attempts.push({ attempt, ok: true });
        return { ok: true, reply: check.reply, ops: check.ops, warnings: check.warnings, attempts };
      }
      lastErrors = check.errors;
      lastReply = check.reply ?? lastReply;
      problems = formatIssuesForLlm(check.errors);
    }

    attempts.push({ attempt, ok: false, problems });
    messages = [
      ...messages,
      { role: "assistant", content: raw },
      { role: "user", content: buildRetryTurn(problems) },
    ];
  }

  return { ok: false, reply: lastReply, errors: lastErrors, attempts };
}
