import { sameName, singularize } from "../schema/naming";
import type {
  Column,
  ColumnType,
  DefaultValue,
  Id,
  ReferentialAction,
  Schema,
  Table,
} from "../schema/types";
import { isUniqueKey } from "../schema/validate";
import { deepEqual } from "../util";
import type { ColumnTypeInput, Op } from "./types";

/**
 * Pure helpers that turn UI gestures (inline edits, inspector forms, canvas
 * connections, deletes) into ops. Manual edits go through exactly the same
 * op pipeline as AI drafts, so validation and history behave identically.
 *
 * Builders take ids (what the UI has) and emit name-based ops.
 */

export function tableById(s: Schema, id: Id): Table {
  const t = s.tables.find((t) => t.id === id);
  if (!t) throw new Error(`Unknown table id ${id}`);
  return t;
}

export function columnById(t: Table, id: Id): Column {
  const c = t.columns.find((c) => c.id === id);
  if (!c) throw new Error(`Unknown column id ${id} in ${t.name}`);
  return c;
}

/** First free name among base, base_2, base_3… (case-insensitive). */
export function freeName(base: string, taken: string[]): string {
  const has = (n: string) => taken.some((t) => sameName(t, n));
  if (!has(base)) return base;
  for (let i = 2; ; i++) if (!has(`${base}_${i}`)) return `${base}_${i}`;
}

export function typeToInput(s: Schema, type: ColumnType): ColumnTypeInput {
  if (type.kind === "enum") {
    const e = s.enums.find((e) => e.id === type.enumId);
    return { kind: "enum", enum: e?.name ?? type.enumId };
  }
  return { ...type };
}

const typeNames = (s: Schema) => [...s.tables.map((t) => t.name), ...s.enums.map((e) => e.name)];

export function newTableOp(s: Schema, base = "new_table"): Op {
  return {
    op: "addTable",
    name: freeName(base, typeNames(s)),
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      {
        name: "created_at",
        type: { kind: "timestamp", withTimezone: s.dialect === "postgres" },
        default: { kind: "now" },
      },
    ],
  };
}

export function newColumnOp(s: Schema, tableId: Id, base = "new_column"): Op {
  const t = tableById(s, tableId);
  return {
    op: "addColumn",
    table: t.name,
    column: {
      name: freeName(base, t.columns.map((c) => c.name)),
      type: { kind: "string", length: 255 },
      nullable: true,
    },
  };
}

export function newEnumOp(s: Schema, base = "new_enum"): Op {
  return { op: "addEnum", name: freeName(base, typeNames(s)), values: ["value_1"] };
}

/** Drop a table, first dropping relations from other tables that reference it. */
export function dropTableOps(s: Schema, tableId: Id): Op[] {
  const t = tableById(s, tableId);
  const incoming = s.relations.filter((r) => r.to.tableId === t.id && r.from.tableId !== t.id);
  return [
    ...incoming.map((r): Op => ({ op: "dropRelation", name: r.name })),
    { op: "dropTable", table: t.name },
  ];
}

/** Columns whose type is the given enum, as `table.column` pairs. */
export function enumUsages(s: Schema, enumId: Id): { table: Table; column: Column }[] {
  return s.tables.flatMap((table) =>
    table.columns.filter((c) => c.type.kind === "enum" && c.type.enumId === enumId).map((column) => ({ table, column })),
  );
}

/**
 * Drop an enum. Columns that use it are first converted to strings long enough
 * for every value (existing defaults stay valid), so the schema never refers
 * to a missing type.
 */
export function dropEnumOps(s: Schema, enumId: Id): Op[] {
  const def = s.enums.find((e) => e.id === enumId);
  if (!def) throw new Error(`Unknown enum id ${enumId}`);
  const length = Math.max(32, ...def.values.map((v) => v.length));
  return [
    ...enumUsages(s, enumId).map(
      ({ table, column }): Op => ({
        op: "changeColumn",
        table: table.name,
        column: column.name,
        set: { type: { kind: "string", length } },
      }),
    ),
    { op: "dropEnum", enum: def.name },
  ];
}

/** Drop a column, first removing relations and primary-key membership that depend on it. */
export function dropColumnOps(s: Schema, tableId: Id, columnId: Id): Op[] {
  const t = tableById(s, tableId);
  const c = columnById(t, columnId);
  const rels = s.relations.filter(
    (r) =>
      (r.from.tableId === t.id && r.from.columnIds.includes(c.id)) ||
      (r.to.tableId === t.id && r.to.columnIds.includes(c.id)),
  );
  const ops: Op[] = rels.map((r) => ({ op: "dropRelation", name: r.name }));
  if (t.primaryKey.includes(c.id))
    ops.push({ op: "changeColumn", table: t.name, column: c.name, set: { primaryKey: false } });
  ops.push({ op: "dropColumn", table: t.name, column: c.name });
  return ops;
}

export interface ColumnPatch {
  name?: string;
  type?: ColumnType;
  nullable?: boolean;
  unique?: boolean;
  /** `null` clears the default. */
  default?: DefaultValue | null;
  /** `null` or "" clears the comment. */
  comment?: string | null;
  primaryKey?: boolean;
}

/** Minimal ops for a column edit: only fields that actually changed. */
export function editColumnOps(s: Schema, tableId: Id, columnId: Id, patch: ColumnPatch): Op[] {
  const t = tableById(s, tableId);
  const c = columnById(t, columnId);
  const set: Extract<Op, { op: "changeColumn" }>["set"] = {};

  if (patch.type !== undefined && !deepEqual(patch.type, c.type)) set.type = typeToInput(s, patch.type);
  if (patch.nullable !== undefined && patch.nullable !== c.nullable) set.nullable = patch.nullable;
  if (patch.unique !== undefined && patch.unique !== c.unique) set.unique = patch.unique;
  if (patch.default !== undefined) {
    if (patch.default === null) {
      if (c.default) set.default = null;
    } else if (!deepEqual(patch.default, c.default)) set.default = patch.default;
  }
  if (patch.comment !== undefined) {
    const next = patch.comment?.trim() ? patch.comment : null;
    if ((next ?? undefined) !== c.comment) set.comment = next;
  }
  if (patch.primaryKey !== undefined && patch.primaryKey !== t.primaryKey.includes(c.id))
    set.primaryKey = patch.primaryKey;

  const ops: Op[] = [];
  if (Object.keys(set).length > 0) ops.push({ op: "changeColumn", table: t.name, column: c.name, set });
  if (patch.name !== undefined && patch.name !== c.name)
    ops.push({ op: "renameColumn", table: t.name, column: c.name, to: patch.name });
  return ops;
}

/** Changing referential actions = drop + re-add under the same name. */
export function setRelationActionsOps(
  s: Schema,
  relationId: Id,
  actions: { onDelete?: ReferentialAction; onUpdate?: ReferentialAction },
): Op[] {
  const r = s.relations.find((r) => r.id === relationId);
  if (!r) throw new Error(`Unknown relation ${relationId}`);
  const from = tableById(s, r.from.tableId);
  const to = tableById(s, r.to.tableId);
  return [
    { op: "dropRelation", name: r.name },
    {
      op: "addRelation",
      name: r.name,
      from: { table: from.name, columns: r.from.columnIds.map((id) => columnById(from, id).name) },
      to: { table: to.name, columns: r.to.columnIds.map((id) => columnById(to, id).name) },
      onDelete: actions.onDelete ?? r.onDelete,
      onUpdate: actions.onUpdate ?? r.onUpdate,
    },
  ];
}

/**
 * Canvas connection between two columns. The end that is a unique key
 * (PK / unique) becomes the referenced side, whichever way the user dragged.
 */
export function connectColumnsOps(
  s: Schema,
  a: { tableId: Id; columnId: Id },
  b: { tableId: Id; columnId: Id },
): Op[] {
  const ta = tableById(s, a.tableId);
  const tb = tableById(s, b.tableId);
  const aKey = isUniqueKey(ta, [a.columnId]);
  const bKey = isUniqueKey(tb, [b.columnId]);
  const [from, fromT, to, toT] = aKey && !bKey ? [b, tb, a, ta] : [a, ta, b, tb];
  return [
    {
      op: "addRelation",
      from: { table: fromT.name, columns: [columnById(fromT, from.columnId).name] },
      to: { table: toT.name, columns: [columnById(toT, to.columnId).name] },
    },
  ];
}

/**
 * "Add a reference to <table>": creates `<singular>_<pk>` with the target's
 * PK type, the relation, and an index on the new FK column.
 */
export function addForeignKeyOps(
  s: Schema,
  fromTableId: Id,
  toTableId: Id,
  options: { nullable?: boolean; onDelete?: ReferentialAction } = {},
): Op[] {
  const from = tableById(s, fromTableId);
  const to = tableById(s, toTableId);
  if (to.primaryKey.length !== 1)
    throw new Error(`'${to.name}' needs a single-column primary key to be referenced automatically.`);
  const pk = columnById(to, to.primaryKey[0]!);
  const name = freeName(`${singularize(to.name)}_${pk.name}`, from.columns.map((c) => c.name));
  return [
    {
      op: "addColumn",
      table: from.name,
      column: { name, type: typeToInput(s, pk.type), nullable: options.nullable ?? false },
    },
    {
      op: "addRelation",
      from: { table: from.name, columns: [name] },
      to: { table: to.name },
      onDelete: options.onDelete ?? (options.nullable ? "setNull" : "cascade"),
    },
    { op: "addIndex", table: from.name, columns: [name] },
  ];
}
