import type { ColumnSpec, ColumnTypeInput, Op } from "../ops/types";
import type { DefaultValue, Dialect, ReferentialAction } from "../schema/types";

/**
 * A tiny vocabulary for writing templates as ops. Templates go through
 * `applyOps` like any other edit, so they are validated by the same engine
 * and adapt to the dialect (MySQL has no time-zone-aware timestamps).
 */

type ColOpts = { nullable?: boolean; unique?: boolean; default?: DefaultValue; comment?: string };

const col = (name: string, type: ColumnTypeInput, o: ColOpts = {}): ColumnSpec => ({
  name,
  type,
  ...(o.nullable ? { nullable: true } : {}),
  ...(o.unique ? { unique: true } : {}),
  ...(o.default ? { default: o.default } : {}),
  ...(o.comment ? { comment: o.comment } : {}),
});

const lit = (value: string | number | boolean): DefaultValue => ({ kind: "literal", value });

export function vocabulary(dialect: Dialect) {
  const tz = dialect === "postgres";
  const ts: ColumnTypeInput = { kind: "timestamp", withTimezone: tz };

  return {
    id: (): ColumnSpec => col("id", { kind: "uuid" }, { default: { kind: "uuid" } }),
    /** A uuid foreign-key column (the relation itself is added with `fk`). */
    ref: (name: string, o: ColOpts = {}) => col(name, { kind: "uuid" }, o),
    str: (name: string, length = 255, o: ColOpts = {}) => col(name, { kind: "string", length }, o),
    text: (name: string, o: ColOpts = {}) => col(name, { kind: "text" }, o),
    int: (name: string, o: ColOpts = {}) => col(name, { kind: "int" }, o),
    small: (name: string, o: ColOpts = {}) => col(name, { kind: "smallint" }, o),
    bool: (name: string, value: boolean) => col(name, { kind: "boolean" }, { default: lit(value) }),
    money: (name: string, o: ColOpts = {}) => col(name, { kind: "decimal", precision: 12, scale: 2 }, o),
    json: (name: string, o: ColOpts = {}) => col(name, { kind: "json" }, o),
    date: (name: string, o: ColOpts = {}) => col(name, { kind: "date" }, o),
    time: (name: string, o: ColOpts = {}) => col(name, { kind: "time" }, o),
    ts: (name: string, o: ColOpts = {}) => col(name, ts, o),
    enumOf: (name: string, enumName: string, o: ColOpts = {}) => col(name, { kind: "enum", enum: enumName }, o),
    createdAt: () => col("created_at", ts, { default: { kind: "now" } }),
    updatedAt: () => col("updated_at", ts, { default: { kind: "now" } }),
    lit,
  };
}

export function table(name: string, columns: ColumnSpec[], comment?: string): Op {
  return { op: "addTable", name, columns, ...(comment ? { comment } : {}) };
}

export function enumDef(name: string, values: string[]): Op {
  return { op: "addEnum", name, values };
}

export function index(tableName: string, columns: string[], unique = false): Op {
  return { op: "addIndex", table: tableName, columns, ...(unique ? { unique: true } : {}) };
}

/**
 * A foreign key `from.column → to.id`, plus an index on the FK column
 * (most databases don't index FKs for you). Pass `index: false` when a
 * composite index already leads with the column.
 */
export function fk(
  from: string,
  column: string,
  to: string,
  onDelete: ReferentialAction = "cascade",
  o: { index?: boolean } = {},
): Op[] {
  const ops: Op[] = [{ op: "addRelation", from: { table: from, columns: [column] }, to: { table: to }, onDelete }];
  if (o.index !== false) ops.push(index(from, [column]));
  return ops;
}

/** Many-to-many through a junction table (composite primary key on both FKs). */
export function manyToMany(a: string, b: string, through: string): Op {
  return { op: "addRelation", from: { table: a }, to: { table: b }, cardinality: "N-N", through };
}
