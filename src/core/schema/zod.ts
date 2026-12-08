import { z } from "zod";
import { DIALECTS, REFERENTIAL_ACTIONS } from "./types";
import type { Schema } from "./types";

/** Zod mirrors of `types.ts`, used to validate stored, imported and API input. */

const name = z.string().min(1).max(63);
const id = z.string().min(1).max(64);

export const scalarColumnTypeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("uuid") }),
  z.strictObject({ kind: z.literal("string"), length: z.number().int().min(1) }),
  z.strictObject({ kind: z.literal("text") }),
  z.strictObject({ kind: z.literal("smallint") }),
  z.strictObject({ kind: z.literal("int") }),
  z.strictObject({ kind: z.literal("bigint") }),
  z.strictObject({
    kind: z.literal("decimal"),
    precision: z.number().int().min(1),
    scale: z.number().int().min(0),
  }),
  z.strictObject({ kind: z.literal("float") }),
  z.strictObject({ kind: z.literal("double") }),
  z.strictObject({ kind: z.literal("boolean") }),
  z.strictObject({ kind: z.literal("date") }),
  z.strictObject({ kind: z.literal("time") }),
  z.strictObject({ kind: z.literal("timestamp"), withTimezone: z.boolean() }),
  z.strictObject({ kind: z.literal("json") }),
  z.strictObject({ kind: z.literal("binary") }),
]);

export const columnTypeSchema = z.union([
  scalarColumnTypeSchema,
  z.strictObject({ kind: z.literal("enum"), enumId: id }),
]);

export const defaultValueSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("literal"),
    value: z.union([z.string().max(1000), z.number(), z.boolean(), z.null()]),
  }),
  z.strictObject({ kind: z.literal("now") }),
  z.strictObject({ kind: z.literal("uuid") }),
  z.strictObject({ kind: z.literal("autoincrement") }),
]);

export const referentialActionSchema = z.enum(REFERENTIAL_ACTIONS);
export const dialectSchema = z.enum(DIALECTS);

const comment = z.string().max(1000);

export const columnSchema = z.strictObject({
  id,
  name,
  type: columnTypeSchema,
  nullable: z.boolean(),
  unique: z.boolean(),
  default: defaultValueSchema.optional(),
  comment: comment.optional(),
});

export const indexSchema = z.strictObject({
  id,
  name,
  columns: z.array(id).min(1),
  unique: z.boolean(),
});

export const tableSchema = z.strictObject({
  id,
  name,
  comment: comment.optional(),
  columns: z.array(columnSchema),
  primaryKey: z.array(id),
  indexes: z.array(indexSchema),
});

export const enumSchema = z.strictObject({
  id,
  name,
  values: z.array(z.string().min(1).max(63)).min(1),
});

const relationEnd = z.strictObject({ tableId: id, columnIds: z.array(id).min(1) });

export const relationSchema = z.strictObject({
  id,
  name,
  from: relationEnd,
  to: relationEnd,
  onDelete: referentialActionSchema,
  onUpdate: referentialActionSchema,
});

export const schemaSchema = z.strictObject({
  formatVersion: z.literal(1),
  dialect: dialectSchema,
  tables: z.array(tableSchema).max(500),
  enums: z.array(enumSchema).max(200),
  relations: z.array(relationSchema).max(2000),
});

// Compile-time check that the Zod schema and the TS type stay in sync.
type _SchemaMatches = z.infer<typeof schemaSchema> extends Schema
  ? Schema extends z.infer<typeof schemaSchema>
    ? true
    : never
  : never;
const _schemaMatches: _SchemaMatches = true;
void _schemaMatches;
