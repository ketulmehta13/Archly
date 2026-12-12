import { checkDraft } from "@/core/ops/draft";
import { formatIssuesForLlm } from "@/core/ops/issues";
import type { OpError, OpWarning } from "@/core/ops/issues";
import { scopeViolations } from "@/core/ops/scope";
import type { Op } from "@/core/ops/types";
import { requirementsToText } from "@/core/modules/requirements/prompt";
import type { Requirements } from "@/core/modules/requirements/schema";
import type { Schema } from "@/core/schema/types";
import { extractJson } from "./json";
import { buildMessages, buildRetryTurn, buildSystemPrompt, draftJsonSchema, shapeHints } from "./prompt";
import type { AiProvider, ChatTurn, TokenUsage } from "./types";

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
  /** Name of the selected table: the draft may only change that table (see core/ops/scope). */
  focus?: string;
  maxRetries?: number;
  signal?: AbortSignal;
  /** Admin's extra instructions (prompt manager). */
  instructions?: string;
  /** The app's requirements, sent with the request so tables follow the approved features. */
  requirements?: Requirements;
}

/** Readable requirements for the database agent (no internal ids), or nothing when empty. */
function requirementsBrief(r: Requirements | undefined): string | undefined {
  if (!r || r.features.length === 0) return undefined;
  return requirementsToText({ ...r, stories: r.stories.slice(0, 15), notes: [] }, false);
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
      usage: TokenUsage;
    }
  | {
      ok: false;
      reply?: string;
      errors: OpError[];
      attempts: AttemptLog[];
      usage: TokenUsage;
    };

/** One structured log line per AI request (summed over retries), for cost tracking. */
export function logUsage(provider: AiProvider, kind: string, ok: boolean, attempts: number, usage: TokenUsage): void {
  console.info(
    `[ai] usage ${JSON.stringify({ kind, provider: provider.name, model: provider.model, ok, attempts, ...usage })}`,
  );
}

export async function draftWithRetry(input: DraftRequest): Promise<DraftResult> {
  const { provider, schema, request, focus } = input;
  const maxRetries = input.maxRetries ?? DEFAULT_MAX_RETRIES;
  const system = buildSystemPrompt(schema.dialect, input.instructions);
  const outputSchema = draftJsonSchema();
  let messages = buildMessages(schema, request, input.history ?? [], focus, requirementsBrief(input.requirements));
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  const onUsage = (u: TokenUsage) => {
    usage.inputTokens += u.inputTokens;
    usage.outputTokens += u.outputTokens;
    usage.cachedTokens = (usage.cachedTokens ?? 0) + (u.cachedTokens ?? 0);
  };
  const done = <T extends { ok: boolean; attempts: AttemptLog[] }>(r: T): T & { usage: TokenUsage } => {
    logUsage(provider, "draft", r.ok, r.attempts.length, usage);
    return { ...r, usage };
  };
  const attempts: AttemptLog[] = [];
  let lastErrors: OpError[] = [];
  let lastReply: string | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const raw = await provider.complete({
      system,
      messages,
      outputSchema,
      context: { schema, request, attempt, ...(input.requirements ? { requirements: input.requirements } : {}) },
      signal: input.signal,
      onUsage,
    });

    let problems: string;
    let hints: string[] = [];
    const json = extractJson(raw);
    if (!json.ok) {
      problems = json.error;
      lastErrors = [{ opIndex: -1, path: "(root)", code: "INVALID_SHAPE", message: json.error }];
    } else {
      const check = checkDraft(schema, json.value);
      const outOfScope = check.ok && focus ? scopeViolations(schema, check.ops, focus) : [];
      if (check.ok && outOfScope.length === 0) {
        attempts.push({ attempt, ok: true });
        return done({ ok: true as const, reply: check.reply, ops: check.ops, warnings: check.warnings, attempts });
      }
      lastErrors = check.ok ? outOfScope : check.errors;
      lastReply = check.reply ?? lastReply;
      problems = formatIssuesForLlm(lastErrors);
      if (!check.ok) hints = shapeHints((json.value as { ops?: unknown } | null)?.ops, check.errors);
    }

    attempts.push({ attempt, ok: false, problems });
    messages = [
      ...messages,
      { role: "assistant", content: raw },
      { role: "user", content: buildRetryTurn(problems, hints) },
    ];
  }

  return done({ ok: false as const, reply: lastReply, errors: lastErrors, attempts });
}
