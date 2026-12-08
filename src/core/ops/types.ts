import { z } from "zod";
import {
  defaultValueSchema,
  referentialActionSchema,
  scalarColumnTypeSchema,
} from "../schema/zod";

/**
 * Edit operations. Ops refer to entities by NAME (LLMs are far more reliable
 * with names than opaque ids); `applyOps` resolves names to stable ids.
 *
 * The Zod schemas below are the single source of truth: TS types are inferred
 * from them, and the same schemas validate LLM output and API input.
 */

const nameInput = z.string().min(1).max(128);
const commentInput = z.string().max(1000);

/** Like ColumnType, but enums are referenced by name. */
export const columnTypeInputSchema = z.union([
  scalarColumnTypeSchema,
  z.strictObject({ kind: z.literal("enum"), enum: nameInput }),
]);

export const columnSpecSchema = z.strictObject({
  name: nameInput,
  type: columnTypeInputSchema,
  nullable: z.boolean().optional(),
  unique: z.boolean().optional(),
  default: defaultValueSchema.optional(),
  comment: commentInput.optional(),
});

const columnList = z.array(nameInput).min(1).max(32);

export const addTableOp = z.strictObject({
  op: z.literal("addTable"),
  name: nameInput,
  columns: z.array(columnSpecSchema).min(1).max(200),
  primaryKey: columnList.optional(),
  comment: commentInput.optional(),
});
export const dropTableOp = z.strictObject({ op: z.literal("dropTable"), table: nameInput });
export const renameTableOp = z.strictObject({
  op: z.literal("renameTable"),
  table: nameInput,
  to: nameInput,
});

export const addColumnOp = z.strictObject({
  op: z.literal("addColumn"),
  table: nameInput,
  column: columnSpecSchema,
  after: nameInput.optional(),
});
export const dropColumnOp = z.strictObject({
  op: z.literal("dropColumn"),
  table: nameInput,
  column: nameInput,
});
export const renameColumnOp = z.strictObject({
  op: z.literal("renameColumn"),
  table: nameInput,
  column: nameInput,
  to: nameInput,
});
export const changeColumnOp = z.strictObject({
  op: z.literal("changeColumn"),
  table: nameInput,
  column: nameInput,
  set: z
    .strictObject({
      type: columnTypeInputSchema.optional(),
      nullable: z.boolean().optional(),
      unique: z.boolean().optional(),
      /** `null` clears the default. */
      default: defaultValueSchema.nullable().optional(),
      /** `null` clears the comment. */
      comment: commentInput.nullable().optional(),
      /** Add the column to (true) or remove it from (false) the primary key. */
      primaryKey: z.boolean().optional(),
    })
    .refine((s) => Object.values(s).some((v) => v !== undefined), {
      message: "set must change at least one property",
    }),
});

export const cardinalitySchema = z.enum(["1-1", "1-N", "N-N"]);

export const addRelationOp = z.strictObject({
  op: z.literal("addRelation"),
  /** Constraint name; generated (fk_<table>_<cols>) when omitted. */
  name: nameInput.optional(),
  from: z.strictObject({
    table: nameInput,
    /** FK columns on the child table. Required unless cardinality is "N-N". */
    columns: columnList.optional(),
  }),
  to: z.strictObject({
    table: nameInput,
    /** Referenced columns; defaults to the target's primary key. */
    columns: columnList.optional(),
  }),
  onDelete: referentialActionSchema.optional(),
  onUpdate: referentialActionSchema.optional(),
  /**
   * "1-1" makes the FK columns unique. "N-N" is shorthand that expands into a
   * junction table named `through` plus two relations.
   */
  cardinality: cardinalitySchema.optional(),
  through: nameInput.optional(),
});
export const dropRelationOp = z.strictObject({ op: z.literal("dropRelation"), name: nameInput });

export const addIndexOp = z.strictObject({
  op: z.literal("addIndex"),
  table: nameInput,
  columns: columnList,
  unique: z.boolean().optional(),
  name: nameInput.optional(),
});
export const dropIndexOp = z.strictObject({
  op: z.literal("dropIndex"),
  table: nameInput,
  name: nameInput,
});

const enumValues = z.array(z.string().min(1).max(128)).max(500);

export const addEnumOp = z.strictObject({
  op: z.literal("addEnum"),
  name: nameInput,
  values: enumValues.min(1),
});
export const changeEnumOp = z.strictObject({
  op: z.literal("changeEnum"),
  enum: nameInput,
  renameTo: nameInput.optional(),
  addValues: enumValues.optional(),
  removeValues: enumValues.optional(),
  renameValues: z
    .array(z.strictObject({ from: z.string().min(1), to: z.string().min(1).max(128) }))
    .max(500)
    .optional(),
});
export const dropEnumOp = z.strictObject({ op: z.literal("dropEnum"), enum: nameInput });

export const opSchema = z.discriminatedUnion("op", [
  addTableOp,
  dropTableOp,
  renameTableOp,
  addColumnOp,
  dropColumnOp,
  renameColumnOp,
  changeColumnOp,
  addRelationOp,
  dropRelationOp,
  addIndexOp,
  dropIndexOp,
  addEnumOp,
  changeEnumOp,
  dropEnumOp,
]);

export const MAX_OPS_PER_BATCH = 100;
export const opsSchema = z.array(opSchema).max(MAX_OPS_PER_BATCH);

/** The only shape the LLM may return. */
export const aiDraftResponseSchema = z.strictObject({
  reply: z.string().max(4000),
  ops: opsSchema,
});

export type ColumnTypeInput = z.infer<typeof columnTypeInputSchema>;
export type ColumnSpec = z.infer<typeof columnSpecSchema>;
export type Op = z.infer<typeof opSchema>;
export type OpKind = Op["op"];
export type OpOf<K extends OpKind> = Extract<Op, { op: K }>;
export type AiDraftResponse = z.infer<typeof aiDraftResponseSchema>;

export const OP_KINDS: OpKind[] = [
  "addTable",
  "dropTable",
  "renameTable",
  "addColumn",
  "dropColumn",
  "renameColumn",
  "changeColumn",
  "addRelation",
  "dropRelation",
  "addIndex",
  "dropIndex",
  "addEnum",
  "changeEnum",
  "dropEnum",
];
