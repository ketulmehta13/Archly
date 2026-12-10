import { z } from "zod";
import { aiDraftResponseSchema } from "@/core/ops/types";
import { schemaToText } from "@/core/schema/describe";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import type { Dialect, Schema } from "@/core/schema/types";
import { scopeInstruction } from "@/core/ops/scope";
import type { ChatTurn } from "./types";

/**
 * Prompt construction. The system prompt is static per dialect (cache
 * friendly); the current schema travels in the final user turn so the model
 * always edits the latest state.
 */

const COLUMN_SPEC = `{"name","type","nullable"?:bool (default false),"unique"?:bool,"default"?,"comment"?}`;

/** The JSON shape of each op kind: listed in the system prompt and repeated in retry feedback. */
const OP_SHAPES: Record<string, string> = {
  addTable: `{"op":"addTable","name","columns":[ColumnSpec,...],"primaryKey"?:[column names],"comment"?}`,
  dropTable: `{"op":"dropTable","table"}`,
  renameTable: `{"op":"renameTable","table","to"}`,
  addColumn: `{"op":"addColumn","table","column":ColumnSpec,"after"?:column name}`,
  dropColumn: `{"op":"dropColumn","table","column"}`,
  renameColumn: `{"op":"renameColumn","table","column","to"}`,
  changeColumn: `{"op":"changeColumn","table","column","set":{"type"?,"nullable"?,"unique"?,"default"?:Default|null,"comment"?:string|null,"primaryKey"?:bool}}`,
  addRelation: `{"op":"addRelation","name"?,"from":{"table","columns"?:[fk columns on the child]},"to":{"table","columns"?:[referenced columns, default: its primary key]},"onDelete"?,"onUpdate"?,"cardinality"?:"1-1"|"1-N"|"N-N","through"?:junction table name}`,
  dropRelation: `{"op":"dropRelation","name"}`,
  addIndex: `{"op":"addIndex","table","columns":[names],"unique"?:bool,"name"?}`,
  dropIndex: `{"op":"dropIndex","table","name"}`,
  addEnum: `{"op":"addEnum","name","values":[strings]}`,
  changeEnum: `{"op":"changeEnum","enum","renameTo"?,"addValues"?,"removeValues"?,"renameValues"?:[{"from","to"}]}`,
  dropEnum: `{"op":"dropEnum","enum"}`,
};

const OP_REFERENCE = `
Ops refer to tables, columns, enums, relations and indexes by NAME. They are applied in order, so later ops can use names created by earlier ops.

Column type (the "type" field) is one of:
  {"kind":"uuid"} {"kind":"string","length":N} {"kind":"text"} {"kind":"smallint"} {"kind":"int"} {"kind":"bigint"}
  {"kind":"decimal","precision":P,"scale":S} {"kind":"float"} {"kind":"double"} {"kind":"boolean"}
  {"kind":"date"} {"kind":"time"} {"kind":"timestamp","withTimezone":true|false} {"kind":"json"} {"kind":"binary"}
  {"kind":"enum","enum":"<enum name>"}
Default (optional "default" field): {"kind":"literal","value":<string|number|boolean|null>} | {"kind":"now"} | {"kind":"uuid"} | {"kind":"autoincrement"}
Column spec: ${COLUMN_SPEC}
Referential action: "cascade" | "restrict" | "setNull" | "setDefault" | "noAction"

Op kinds:
${Object.values(OP_SHAPES)
  .map((s) => `  ${s}`)
  .join("\n")}

Relations:
  - 1-N: add the FK column on the child first (addColumn or inside addTable), then addRelation from child.columns to the parent.
  - 1-1: same as 1-N with "cardinality":"1-1" (the FK column becomes unique).
  - N-N: a single addRelation with "cardinality":"N-N", no from.columns, and "through" set to the junction table name.
    It creates that table with both FKs as a composite primary key. Do not create the junction table yourself. Example:
    {"op":"addRelation","from":{"table":"students"},"to":{"table":"courses"},"cardinality":"N-N","through":"enrollments"}
  - FK column types must match the referenced column exactly (uuid -> uuid, int -> int, bigint -> bigint).
  - Dropping a table or column that a relation uses requires dropping that relation first.
`.trim();

const CONVENTIONS = `
Conventions (follow the existing schema's style when it differs):
  - snake_case identifiers, plural table names (users, order_items), singular column names.
  - Every table gets a primary key, usually "id" {"kind":"uuid"} with default {"kind":"uuid"}; reuse the existing schema's id type if it uses int/bigint (then default {"kind":"autoincrement"}).
  - Foreign keys are named <singular parent>_id, have the parent key's type, and get an index (addIndex) unless they lead the primary key.
  - Add created_at (timestamp, default now) to new entity tables. Choose onDelete deliberately: "cascade" for owned children, "setNull" for optional links (the FK column must then be nullable), otherwise "restrict".
  - Prefer an enum for small fixed sets of states. Use decimal for money, never float.
  - Adding a NOT NULL column to an existing table needs a default, or make it nullable.
`.trim();

export function buildSystemPrompt(dialect: Dialect): string {
  return `You are DraftDB, an expert relational database designer. You edit a ${DIALECT_LABEL[dialect]} schema by proposing a list of operations ("ops"). The user reviews your ops before anything is applied.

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

/** The request turn: current schema plus the user's message. */
export function buildRequestTurn(schema: Schema, request: string, focus?: string): string {
  const scope = focus ? `\n\n${scopeInstruction(focus)}` : "";
  return `Current schema:\n${schemaToText(schema)}${scope}\n\nRequest: ${request}`;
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

export function buildMessages(schema: Schema, request: string, history: ChatTurn[], focus?: string): ChatTurn[] {
  return [...history, { role: "user", content: buildRequestTurn(schema, request, focus) }];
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
