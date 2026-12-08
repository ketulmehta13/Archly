import type { z } from "zod";
import type { Schema } from "../schema/types";
import { applyOps, expandOps } from "./apply";
import type { ApplyOptions, OpOutcome } from "./apply";
import type { OpError, OpWarning } from "./issues";
import { aiDraftResponseSchema, OP_KINDS, opsSchema } from "./types";
import type { Op } from "./types";

/**
 * Shape + integrity validation of a proposed batch of ops (from the LLM or
 * the API). This is the function the AI retry loop calls: on failure its
 * `errors` are formatted and sent back to the model verbatim.
 */

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: OpError[] };

export type DraftCheck =
  | {
      ok: true;
      reply: string;
      /** Ops with N-N shorthand expanded: exactly what the user reviews. */
      ops: Op[];
      schema: Schema;
      warnings: OpWarning[];
      outcomes: OpOutcome[];
    }
  | { ok: false; reply?: string; errors: OpError[] };

export function parseOps(input: unknown): ParseResult<Op[]> {
  const pre = unknownOpErrors(input, "");
  if (pre.length) return { ok: false, errors: pre };
  const r = opsSchema.safeParse(input);
  return r.success ? { ok: true, value: r.data } : { ok: false, errors: zodToOpErrors(r.error, []) };
}

export function parseAiResponse(input: unknown): ParseResult<{ reply: string; ops: Op[] }> {
  const ops = (input as { ops?: unknown } | null)?.ops;
  const pre = unknownOpErrors(ops, "");
  if (pre.length) return { ok: false, errors: pre };
  const r = aiDraftResponseSchema.safeParse(input);
  return r.success
    ? { ok: true, value: r.data }
    : { ok: false, errors: zodToOpErrors(r.error, ["ops"]) };
}

/** Parse a raw LLM response and validate it against the current schema. */
export function checkDraft(schema: Schema, raw: unknown, options: ApplyOptions = {}): DraftCheck {
  const parsed = parseAiResponse(raw);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const { reply, ops } = parsed.value;
  const result = applyOps(schema, ops, options);
  if (!result.ok) return { ok: false, reply, errors: result.errors };
  return {
    ok: true,
    reply,
    ops: expandOps(schema, ops, options),
    schema: result.schema,
    warnings: result.warnings,
    outcomes: result.outcomes,
  };
}

/** Friendlier message than Zod's generic union error for an unknown `op`. */
function unknownOpErrors(ops: unknown, _prefix: string): OpError[] {
  if (!Array.isArray(ops)) return [];
  const errors: OpError[] = [];
  ops.forEach((o, i) => {
    const kind = (o as { op?: unknown } | null)?.op;
    if (typeof kind !== "string" || !(OP_KINDS as string[]).includes(kind))
      errors.push({
        opIndex: i,
        path: `ops[${i}].op`,
        code: "INVALID_SHAPE",
        message: `Unknown op ${JSON.stringify(kind)}. Allowed: ${OP_KINDS.join(", ")}.`,
      });
  });
  return errors;
}

function zodToOpErrors(error: z.ZodError, opsPrefix: (string | number)[]): OpError[] {
  return error.issues.map((issue) => {
    const path = issue.path as (string | number | symbol)[];
    const rel = path.slice(opsPrefix.length);
    const underOps = opsPrefix.every((p, i) => path[i] === p);
    const opIndex = underOps && typeof rel[0] === "number" ? rel[0] : -1;
    const shown = underOps ? ["ops", ...rel] : path;
    return {
      opIndex,
      path: formatPath(shown) || "(root)",
      code: "INVALID_SHAPE" as const,
      message: issue.message,
    };
  });
}

function formatPath(path: (string | number | symbol)[]): string {
  return path
    .map((p, i) => (typeof p === "number" ? `[${p}]` : `${i === 0 ? "" : "."}${String(p)}`))
    .join("");
}
