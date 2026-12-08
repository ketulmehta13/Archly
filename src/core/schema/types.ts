/**
 * DraftDB schema model.
 *
 * The schema is stored as structured JSON. Every entity carries a stable `id`
 * so renames can be tracked (migration diffs emit RENAME instead of DROP+ADD,
 * canvas positions survive renames, and draft review can match before/after).
 *
 * Arrays (not maps) are used wherever order matters for generated DDL.
 * Cardinality is intentionally NOT stored: it is derived from constraints
 * (see `cardinality.ts`) so the diagram can never disagree with the DDL.
 */

export type Dialect = "postgres" | "mysql";
export const DIALECTS = ["postgres", "mysql"] as const satisfies readonly Dialect[];

/** Stable identifier, e.g. "tbl_a1b2c3d4", "col_…", "rel_…", "idx_…", "enm_…". */
export type Id = string;

export interface Schema {
  /** Version of this JSON format itself (not the project version). */
  formatVersion: 1;
  dialect: Dialect;
  tables: Table[];
  enums: EnumDef[];
  relations: Relation[];
}

export interface Table {
  id: Id;
  name: string;
  comment?: string;
  columns: Column[];
  /** Column ids, in key order. Composite keys allowed; may be empty (linted). */
  primaryKey: Id[];
  indexes: Index[];
}

export interface Column {
  id: Id;
  name: string;
  type: ColumnType;
  nullable: boolean;
  /** Single-column uniqueness. Multi-column uniqueness is a unique Index. */
  unique: boolean;
  default?: DefaultValue;
  comment?: string;
}

export type ScalarColumnType =
  | { kind: "uuid" }
  | { kind: "string"; length: number }
  | { kind: "text" }
  | { kind: "smallint" }
  | { kind: "int" }
  | { kind: "bigint" }
  | { kind: "decimal"; precision: number; scale: number }
  | { kind: "float" }
  | { kind: "double" }
  | { kind: "boolean" }
  | { kind: "date" }
  | { kind: "time" }
  | { kind: "timestamp"; withTimezone: boolean }
  | { kind: "json" }
  | { kind: "binary" };

export type ColumnType = ScalarColumnType | { kind: "enum"; enumId: Id };
export type ColumnTypeKind = ColumnType["kind"];

/**
 * Structured defaults only, never raw SQL: portable across dialects and
 * immune to injection through imported or AI-generated expressions.
 */
export type DefaultValue =
  | { kind: "literal"; value: string | number | boolean | null }
  | { kind: "now" }
  | { kind: "uuid" }
  | { kind: "autoincrement" };

export interface Index {
  id: Id;
  name: string;
  /** Column ids, in index order. */
  columns: Id[];
  unique: boolean;
}

export interface EnumDef {
  id: Id;
  name: string;
  values: string[];
}

export const REFERENTIAL_ACTIONS = [
  "cascade",
  "restrict",
  "setNull",
  "setDefault",
  "noAction",
] as const;
export type ReferentialAction = (typeof REFERENTIAL_ACTIONS)[number];

/** A foreign key. `from` is the child (FK holder), `to` the referenced parent. */
export interface Relation {
  id: Id;
  name: string;
  from: { tableId: Id; columnIds: Id[] };
  to: { tableId: Id; columnIds: Id[] };
  onDelete: ReferentialAction;
  onUpdate: ReferentialAction;
}

export type Cardinality = "1-1" | "1-N" | "N-N";

export function emptySchema(dialect: Dialect): Schema {
  return { formatVersion: 1, dialect, tables: [], enums: [], relations: [] };
}
