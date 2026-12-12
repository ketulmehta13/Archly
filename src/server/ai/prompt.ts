import { z } from "zod";
import { aiDraftResponseSchema } from "@/core/ops/types";
import { schemaToText } from "@/core/schema/describe";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import type { Dialect, Schema } from "@/core/schema/types";
import { COLUMN_SPEC, CONVENTIONS, OP_REFERENCE, OP_SHAPES } from "@/core/ops/reference";
import { scopeInstruction } from "@/core/ops/scope";
import type { ChatTurn } from "./types";

/**
 * Prompt construction. The system prompt is static per dialect (cache
 * friendly); the current schema travels in the final user turn so the model
 * always edits the latest state.
 */

export function buildSystemPrompt(dialect: Dialect, instructions?: string): string {
  return basePrompt(dialect) + (instructions?.trim() ? `\n\nAdditional instructions:\n${instructions.trim()}` : "");
}

function basePrompt(dialect: Dialect): string {
  return `You are Archly, an expert relational database designer. You edit a ${DIALECT_LABEL[dialect]} schema by proposing a list of operations ("ops"). The user reviews your ops before anything is applied.

Respond with ONLY a JSON object, no prose outside it:
{"reply": "<1-3 sentences explaining what you changed and why, or answering the question>", "ops": [ ...ops ]}

Rules:
  - Make the smallest set of ops that fully satisfies the request. Do not rewrite unrelated parts of the schema.
  - If the request is a question or is unclear, answer or ask in "reply" and return "ops": [].
  - Never invent tables or columns that the ops reference without creating them first.
  - When a request applies to every table, go through each table in the current schema and add what is missing there; a table that already has part of it still needs the rest. "Timestamps" means created_at and updated_at.
  - Every op is validated against the current schema. If validation fails you will receive the errors: fix them and return the complete corrected {"reply","ops"} for the ORIGINAL request, relative to the unchanged current schema.

${OP_REFERENCE}

${CONVENTIONS}

Example. Request: "users can write posts". Response:
{"reply":"Added a posts table owned by users, with an indexed user_id foreign key that cascades on delete.","ops":[
 {"op":"addTable","name":"posts","columns":[
   {"name":"id","type":{"kind":"uuid"},"default":{"kind":"uuid"}},
   {"name":"user_id","type":{"kind":"uuid"}},
   {"name":"title","type":{"kind":"string","length":200}},
   {"name":"body","type":{"kind":"text"}},
   {"name":"created_at","type":{"kind":"timestamp","withTimezone":${dialect === "postgres"}},"default":{"kind":"now"}}],
  "primaryKey":["id"]},
 {"op":"addRelation","from":{"table":"posts","columns":["user_id"]},"to":{"table":"users"},"onDelete":"cascade"},
 {"op":"addIndex","table":"posts","columns":["user_id"]}]}${dialect === "mysql" ? "\n\nMySQL notes: timestamps must use withTimezone false; text/json/binary columns cannot be indexed, unique or have literal defaults." : ""}`;
}

/** The request turn: current schema, the app's requirements when given, plus the user's message. */
function buildRequestTurn(schema: Schema, request: string, focus?: string, brief?: string): string {
  const scope = focus ? `\n\n${scopeInstruction(focus)}` : "";
  const reqs = brief ? `\n\nApp requirements (approved):\n${brief}` : "";
  return `Current schema:\n${schemaToText(schema)}${scope}${reqs}\n\nRequest: ${request}`;
}

/**
 * Expected JSON shapes for the ops that failed with a shape error, so the
 * retry shows the right structure instead of only a parser complaint. Reads
 * the op kind from the model's own (invalid) output.
 */
export function shapeHints(rawOps: unknown, errors: { opIndex: number; path: string; code: string }[]): string[] {
  const ops = Array.isArray(rawOps) ? rawOps : [];
  const hints = new Set<string>();
  for (const e of errors) {
    if (e.code !== "INVALID_SHAPE" && e.code !== "MISSING_FIELD") continue;
    const kind = (ops[e.opIndex] as { op?: unknown } | undefined)?.op;
    const shape = typeof kind === "string" ? OP_SHAPES[kind] : undefined;
    if (shape) hints.add(`${kind}: ${shape}`);
    const inColumnSpec = /^ops\[\d+\]\.(columns\[\d+\]|column)(\.|$)/.test(e.path);
    if ((kind === "addTable" || kind === "addColumn") && inColumnSpec)
      hints.add(`ColumnSpec: ${COLUMN_SPEC}, where "type" is an object such as {"kind":"string","length":255}`);
  }
  return [...hints];
}

/** Feedback turn after a failed attempt. */
export function buildRetryTurn(problems: string, hints: string[] = []): string {
  const shapes = hints.length ? `\n\nExpected shapes:\n${hints.map((h) => `  ${h}`).join("\n")}` : "";
  return `Your previous response could not be applied:\n${problems}${shapes}\n\nReturn the corrected complete JSON object {"reply","ops"} for the original request. The current schema is unchanged.`;
}

export function buildMessages(
  schema: Schema,
  request: string,
  history: ChatTurn[],
  focus?: string,
  brief?: string,
): ChatTurn[] {
  return [...history, { role: "user", content: buildRequestTurn(schema, request, focus, brief) }];
}

let cachedJsonSchema: Record<string, unknown> | undefined;

/** JSON Schema of `{ reply, ops }` for providers with structured output. */
export function draftJsonSchema(): Record<string, unknown> {
  if (!cachedJsonSchema) {
    const { $schema: _drop, ...rest } = z.toJSONSchema(aiDraftResponseSchema, {
      unrepresentable: "any",
    }) as Record<string, unknown>;
    void _drop;
    cachedJsonSchema = rest;
  }
  return cachedJsonSchema;
}
