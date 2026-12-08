import type { ErrorCode } from "../ops/issues";
import {
  allowsLiteralDefault,
  describeType,
  fkTypesCompatible,
  isIndexable,
  isIntegerType,
  isNumericType,
  isTemporalType,
  typeProblem,
} from "./dialects";
import { enumValueProblem, identifierProblem } from "./naming";
import type { Column, Dialect, EnumDef, Id, Schema, Table } from "./types";

/**
 * Whole-schema integrity checks. These are the "deferred" checks run after a
 * batch of ops (so e.g. changing users.id and orders.user_id to bigint in two
 * ops is valid even though the intermediate state is not), and the full check
 * run on imported schemas.
 */

export interface SchemaIssue {
  code: ErrorCode;
  message: string;
  /** Human-readable location, e.g. "orders.user_id" or "relation fk_x". */
  path: string;
  /** Entities involved; used to attribute the issue to the op that caused it. */
  entityIds: Id[];
}

export function validateSchema(schema: Schema): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const add = (code: ErrorCode, path: string, entityIds: Id[], message: string) =>
    issues.push({ code, path, entityIds, message });

  const enumsById = new Map(schema.enums.map((e) => [e.id, e]));
  const tablesById = new Map(schema.tables.map((t) => [t.id, t]));

  // --- global namespaces -------------------------------------------------
  checkUniqueNames(
    [...schema.tables.map((t) => ({ id: t.id, name: t.name })), ...schema.enums],
    "table/enum",
    add,
  );
  checkUniqueNames(schema.relations, "relation", add);
  checkUniqueNames(
    schema.tables.flatMap((t) => t.indexes),
    "index",
    add,
  );

  // --- enums ---------------------------------------------------------------
  for (const e of schema.enums) {
    const p = identifierProblem(e.name);
    if (p) add("INVALID_NAME", `enum ${e.name}`, [e.id], `Enum name '${e.name}' ${p}.`);
    if (e.values.length === 0)
      add("EMPTY_ENUM", `enum ${e.name}`, [e.id], `Enum '${e.name}' must have at least one value.`);
    const seen = new Set<string>();
    for (const v of e.values) {
      const vp = enumValueProblem(v);
      if (vp) add("INVALID_NAME", `enum ${e.name}`, [e.id], `Enum value '${v}' ${vp}.`);
      if (seen.has(v))
        add("DUPLICATE_VALUE", `enum ${e.name}`, [e.id], `Enum '${e.name}' lists '${v}' twice.`);
      seen.add(v);
    }
  }

  // --- tables & columns ----------------------------------------------------
  for (const t of schema.tables) {
    const tp = identifierProblem(t.name);
    if (tp) add("INVALID_NAME", t.name, [t.id], `Table name '${t.name}' ${tp}.`);
    if (t.columns.length === 0)
      add("LAST_COLUMN", t.name, [t.id], `Table '${t.name}' must have at least one column.`);

    checkUniqueNames(t.columns, `column in '${t.name}'`, add);
    const colsById = new Map(t.columns.map((c) => [c.id, c]));

    for (const c of t.columns) {
      const path = `${t.name}.${c.name}`;
      const cp = identifierProblem(c.name);
      if (cp) add("INVALID_NAME", path, [c.id], `Column name '${c.name}' ${cp}.`);
      checkColumn(schema.dialect, t, c, enumsById, path, add);
    }

    // primary key
    const pkSeen = new Set<Id>();
    for (const colId of t.primaryKey) {
      const col = colsById.get(colId);
      if (!col) {
        add("DANGLING_REFERENCE", t.name, [t.id], `Primary key of '${t.name}' references a missing column.`);
        continue;
      }
      if (pkSeen.has(colId))
        add("DUPLICATE_COLUMN", t.name, [t.id, colId], `Primary key of '${t.name}' lists '${col.name}' twice.`);
      pkSeen.add(colId);
      if (col.nullable)
        add(
          "NULLABLE_PRIMARY_KEY",
          `${t.name}.${col.name}`,
          [t.id, colId],
          `Primary key column '${t.name}.${col.name}' must be NOT NULL (set nullable: false).`,
        );
      if (!isIndexable(schema.dialect, col.type))
        add(
          "NOT_INDEXABLE",
          `${t.name}.${col.name}`,
          [t.id, colId],
          `MySQL cannot use ${describeType(col.type)} column '${t.name}.${col.name}' in a primary key; use string(n) instead.`,
        );
    }

    // indexes
    for (const idx of t.indexes) {
      const path = `${t.name} index ${idx.name}`;
      const ip = identifierProblem(idx.name);
      if (ip) add("INVALID_NAME", path, [idx.id], `Index name '${idx.name}' ${ip}.`);
      const seen = new Set<Id>();
      for (const colId of idx.columns) {
        const col = colsById.get(colId);
        if (!col) {
          add("DANGLING_REFERENCE", path, [idx.id], `Index '${idx.name}' references a missing column.`);
          continue;
        }
        if (seen.has(colId))
          add("DUPLICATE_COLUMN", path, [idx.id], `Index '${idx.name}' lists '${col.name}' twice.`);
        seen.add(colId);
        if (!isIndexable(schema.dialect, col.type))
          add(
            "NOT_INDEXABLE",
            path,
            [idx.id, colId],
            `MySQL cannot index ${describeType(col.type)} column '${t.name}.${col.name}'; use string(n) instead.`,
          );
      }
    }
  }

  // --- relations -------------------------------------------------------------
  for (const r of schema.relations) {
    const path = `relation ${r.name}`;
    const rp = identifierProblem(r.name);
    if (rp) add("INVALID_NAME", path, [r.id], `Relation name '${r.name}' ${rp}.`);

    const fromT = tablesById.get(r.from.tableId);
    const toT = tablesById.get(r.to.tableId);
    if (!fromT || !toT) {
      add("DANGLING_REFERENCE", path, [r.id], `Relation '${r.name}' references a missing table.`);
      continue;
    }
    const fromCols = r.from.columnIds.map((id) => fromT.columns.find((c) => c.id === id));
    const toCols = r.to.columnIds.map((id) => toT.columns.find((c) => c.id === id));
    if (fromCols.some((c) => !c) || toCols.some((c) => !c)) {
      add("DANGLING_REFERENCE", path, [r.id], `Relation '${r.name}' references a missing column.`);
      continue;
    }
    const fc = fromCols as Column[];
    const tc = toCols as Column[];
    const involved = [r.id, ...r.from.columnIds, ...r.to.columnIds];

    if (fc.length !== tc.length || fc.length === 0) {
      add(
        "COLUMN_COUNT_MISMATCH",
        path,
        involved,
        `Relation '${r.name}' maps ${fc.length} column(s) to ${tc.length}; counts must match.`,
      );
      continue;
    }

    fc.forEach((f, i) => {
      const t = tc[i]!;
      if (!fkTypesCompatible(f.type, t.type))
        add(
          "FK_TYPE_MISMATCH",
          path,
          involved,
          `Relation '${r.name}': '${fromT.name}.${f.name}' is ${describeType(f.type, schema.enums)} ` +
            `but references '${toT.name}.${t.name}' which is ${describeType(t.type, schema.enums)}. ` +
            `Change one with changeColumn so the types match.`,
        );
    });

    if (!isUniqueKey(toT, r.to.columnIds))
      add(
        "FK_TARGET_NOT_UNIQUE",
        path,
        involved,
        `Relation '${r.name}' must reference the primary key or a unique column/index of '${toT.name}', ` +
          `but (${tc.map((c) => c.name).join(", ")}) is not unique.`,
      );

    for (const [which, action] of [
      ["onDelete", r.onDelete],
      ["onUpdate", r.onUpdate],
    ] as const) {
      if (action === "setNull" && fc.some((c) => !c.nullable))
        add(
          "FK_ACTION_INVALID",
          path,
          involved,
          `Relation '${r.name}' uses ${which}: setNull but its FK column(s) are NOT NULL; ` +
            `make them nullable or use another action.`,
        );
      if (action === "setDefault" && schema.dialect === "mysql")
        add(
          "FK_ACTION_INVALID",
          path,
          involved,
          `MySQL (InnoDB) does not support ${which}: setDefault; use restrict, cascade, setNull or noAction.`,
        );
    }
  }

  return issues;
}

/** True if `colIds` (as a set) is the table's PK, a unique column, or a unique index. */
export function isUniqueKey(table: Table, colIds: Id[]): boolean {
  const target = new Set(colIds);
  const sameSet = (ids: Id[]) => ids.length === target.size && ids.every((id) => target.has(id));
  if (table.primaryKey.length > 0 && sameSet(table.primaryKey)) return true;
  if (colIds.length === 1 && table.columns.find((c) => c.id === colIds[0])?.unique) return true;
  return table.indexes.some((i) => i.unique && sameSet(i.columns));
}

type AddFn = (code: ErrorCode, path: string, entityIds: Id[], message: string) => void;

function checkUniqueNames(items: { id: Id; name: string }[], kind: string, add: AddFn) {
  const seen = new Map<string, Id>();
  for (const it of items) {
    const key = it.name.toLowerCase();
    const prev = seen.get(key);
    if (prev !== undefined)
      add("NAME_TAKEN", it.name, [prev, it.id], `Duplicate ${kind} name '${it.name}'.`);
    else seen.set(key, it.id);
  }
}

function checkColumn(
  dialect: Dialect,
  table: Table,
  col: Column,
  enumsById: Map<Id, EnumDef>,
  path: string,
  add: AddFn,
) {
  const ids = [col.id];
  const { type } = col;

  let enumDef: EnumDef | undefined;
  if (type.kind === "enum") {
    enumDef = enumsById.get(type.enumId);
    if (!enumDef) {
      add("DANGLING_REFERENCE", path, ids, `Column '${path}' uses an enum that no longer exists.`);
      return;
    }
  }

  const tp = typeProblem(dialect, type);
  if (tp) add("UNSUPPORTED_TYPE", path, ids, `Column '${path}': ${tp}.`);

  if (col.unique && !isIndexable(dialect, type))
    add(
      "NOT_INDEXABLE",
      path,
      ids,
      `MySQL cannot put a unique constraint on ${describeType(type)} column '${path}'; use string(n) instead.`,
    );

  const d = col.default;
  if (!d) return;
  const bad = (msg: string) => add("INVALID_DEFAULT", path, ids, `Column '${path}': ${msg}`);

  switch (d.kind) {
    case "autoincrement": {
      if (!isIntegerType(type))
        return bad("autoincrement default requires an integer type (smallint, int or bigint).");
      const keyed =
        table.primaryKey.includes(col.id) ||
        col.unique ||
        table.indexes.some((i) => i.columns[0] === col.id);
      if (dialect === "mysql" && !keyed)
        return bad("MySQL requires an autoincrement column to be part of a key.");
      return;
    }
    case "now":
      if (!isTemporalType(type)) return bad("now default requires a date, time or timestamp type.");
      return;
    case "uuid":
      if (type.kind !== "uuid" && !(type.kind === "string" && type.length >= 36))
        return bad("uuid default requires a uuid or string(36+) type.");
      return;
    case "literal": {
      const v = d.value;
      if (v === null) {
        if (!col.nullable) bad("default null requires the column to be nullable.");
        return;
      }
      if (!allowsLiteralDefault(dialect, type))
        return bad(`${describeType(type)} columns cannot have a literal default in ${dialect === "mysql" ? "MySQL" : "this dialect"}.`);
      if (type.kind === "boolean") {
        if (typeof v !== "boolean") bad(`default must be true or false, got ${JSON.stringify(v)}.`);
        return;
      }
      if (isNumericType(type)) {
        if (typeof v !== "number") return bad(`default must be a number, got ${JSON.stringify(v)}.`);
        if (isIntegerType(type) && !Number.isInteger(v)) bad(`default must be an integer, got ${v}.`);
        return;
      }
      if (typeof v !== "string") return bad(`default must be a string, got ${JSON.stringify(v)}.`);
      if (enumDef && !enumDef.values.includes(v))
        return bad(`default '${v}' is not a value of enum '${enumDef.name}' (${enumDef.values.join(", ")}).`);
      if (type.kind === "string" && v.length > type.length)
        return bad(`default is longer than string(${type.length}).`);
      return;
    }
  }
}
