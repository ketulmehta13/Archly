import { randomIds } from "../schema/ids";
import type { IdGen } from "../schema/ids";
import {
  closestName,
  enumValueProblem,
  identifierProblem,
  isReservedWord,
  MAX_IDENTIFIER_LENGTH,
  sameName,
  singularize,
} from "../schema/naming";
import type {
  Column,
  ColumnType,
  EnumDef,
  Id,
  Index,
  Relation,
  Schema,
  Table,
} from "../schema/types";
import { isUniqueKey, validateSchema } from "../schema/validate";
import { deepEqual, quoteList } from "../util";
import { OpFailure } from "./issues";
import type { OpError, OpWarning, WarningCode } from "./issues";
import type { ColumnSpec, ColumnTypeInput, Op, OpOf } from "./types";

/**
 * applyOps(schema, ops) → newSchema
 *
 * Pure: never mutates its input, and given the same IdGen produces the same
 * output. Untouched tables, columns, relations and enums keep reference
 * identity (structural sharing), so "untouched parts remain identical" holds
 * in the strongest sense and React can skip re-rendering them.
 *
 * Validation happens in two layers:
 *  1. Structural, per op: entities exist, names are valid and free, etc.
 *     A failing op is skipped and later ops still run, so the LLM gets
 *     every error in one round-trip.
 *  2. Deferred, whole-schema (`validateSchema`) after the batch: FK type
 *     compatibility, defaults, nullability, dialect rules. Deferring these
 *     lets a batch pass through temporarily inconsistent states (change
 *     users.id to bigint, then orders.user_id to bigint). Each deferred issue
 *     is attributed to the last op that touched an involved entity; issues
 *     that pre-date the batch are ignored.
 */

export interface ApplyOptions {
  newId?: IdGen;
}

export type OpStatus =
  /** Applied and consistent. */
  | "applied"
  /** Rejected by structural validation; not applied. */
  | "failed"
  /** Applied, but leaves the schema inconsistent (deferred check failed). */
  | "invalid";

export interface OpOutcome {
  index: number;
  op: Op;
  status: OpStatus;
  errors: OpError[];
  warnings: OpWarning[];
  /** For N-N addRelation shorthand: the concrete ops it expanded into. */
  expandedTo?: Op[];
}

export interface ApplyDetailedResult {
  /** Schema after every structurally-valid op. Only safe to persist if `valid`. */
  schema: Schema;
  outcomes: OpOutcome[];
  errors: OpError[];
  warnings: OpWarning[];
  valid: boolean;
}

export type ApplyResult =
  | { ok: true; schema: Schema; warnings: OpWarning[]; outcomes: OpOutcome[] }
  | { ok: false; errors: OpError[]; warnings: OpWarning[]; outcomes: OpOutcome[] };

export function applyOps(schema: Schema, ops: Op[], options: ApplyOptions = {}): ApplyResult {
  const r = applyOpsDetailed(schema, ops, options);
  return r.valid
    ? { ok: true, schema: r.schema, warnings: r.warnings, outcomes: r.outcomes }
    : { ok: false, errors: r.errors, warnings: r.warnings, outcomes: r.outcomes };
}

/** Replaces N-N shorthand with the concrete ops it expands into. */
export function expandOps(schema: Schema, ops: Op[], options: ApplyOptions = {}): Op[] {
  const { outcomes } = applyOpsDetailed(schema, ops, options);
  return outcomes.flatMap((o) => o.expandedTo ?? [o.op]);
}

export function applyOpsDetailed(
  schema: Schema,
  ops: Op[],
  options: ApplyOptions = {},
): ApplyDetailedResult {
  const newId = options.newId ?? randomIds;
  const created = { tables: new Set<Id>(), columns: new Set<Id>() };
  const touchedByOp: Set<Id>[] = [];
  const outcomes: OpOutcome[] = [];
  let current = schema;

  ops.forEach((op, index) => {
    const ctx = new Ctx(index, newId, created);
    const outcome: OpOutcome = { index, op, status: "applied", errors: [], warnings: [] };
    try {
      if (op.op === "addRelation" && op.cardinality === "N-N") {
        const expanded = expandManyToMany(current, op);
        let next = current;
        expanded.forEach((sub, j) => {
          try {
            next = applyOne(next, sub, ctx);
          } catch (e) {
            if (e instanceof OpFailure)
              throw new OpFailure(e.code, `While creating junction table: ${e.message}`, `expanded[${j}]${e.subPath ? "." + e.subPath : ""}`);
            throw e;
          }
        });
        current = next;
        outcome.expandedTo = expanded;
      } else {
        current = applyOne(current, op, ctx);
      }
      outcome.warnings = ctx.warnings;
      touchedByOp[index] = ctx.touched;
    } catch (e) {
      if (!(e instanceof OpFailure)) throw e;
      outcome.status = "failed";
      outcome.errors.push({
        opIndex: index,
        path: opPath(index, e.subPath),
        code: e.code,
        message: e.message,
      });
      touchedByOp[index] = new Set();
    }
    outcomes.push(outcome);
  });

  // Deferred whole-schema checks, attributed to the op that caused them.
  for (const issue of validateSchema(current)) {
    let culprit = -1;
    for (let i = touchedByOp.length - 1; i >= 0; i--) {
      if (issue.entityIds.some((id) => touchedByOp[i]!.has(id))) {
        culprit = i;
        break;
      }
    }
    if (culprit === -1) continue; // pre-existing issue, not caused by this batch
    const outcome = outcomes[culprit]!;
    outcome.status = "invalid";
    outcome.errors.push({
      opIndex: culprit,
      path: opPath(culprit),
      code: issue.code,
      message: issue.message,
    });
  }

  const errors = outcomes.flatMap((o) => o.errors);
  const warnings = outcomes.flatMap((o) => o.warnings);
  return { schema: current, outcomes, errors, warnings, valid: errors.length === 0 };
}

// ---------------------------------------------------------------------------
// Context & helpers
// ---------------------------------------------------------------------------

class Ctx {
  readonly warnings: OpWarning[] = [];
  readonly touched = new Set<Id>();
  constructor(
    readonly index: number,
    readonly newId: IdGen,
    readonly created: { tables: Set<Id>; columns: Set<Id> },
  ) {}
  warn(code: WarningCode, message: string, subPath = "") {
    this.warnings.push({ opIndex: this.index, path: opPath(this.index, subPath), code, message });
  }
  touch(...ids: Id[]) {
    for (const id of ids) this.touched.add(id);
  }
}

function opPath(index: number, subPath = ""): string {
  return `ops[${index}]${subPath ? "." + subPath : ""}`;
}

function hint(name: string, candidates: string[]): string {
  const close = closestName(name, candidates);
  if (close) return ` Did you mean '${close}'?`;
  if (candidates.length === 0) return "";
  return ` Existing: ${quoteList(candidates.slice(0, 25))}.`;
}

function findTable(s: Schema, name: string, subPath: string): Table {
  const t = s.tables.find((t) => sameName(t.name, name));
  if (!t)
    throw new OpFailure(
      "TABLE_NOT_FOUND",
      `Table '${name}' does not exist.${hint(name, s.tables.map((t) => t.name))}`,
      subPath,
    );
  return t;
}

function findColumn(t: Table, name: string, subPath: string): Column {
  const c = t.columns.find((c) => sameName(c.name, name));
  if (!c)
    throw new OpFailure(
      "COLUMN_NOT_FOUND",
      `Column '${name}' does not exist in table '${t.name}'.${hint(name, t.columns.map((c) => c.name))}`,
      subPath,
    );
  return c;
}

function findEnum(s: Schema, name: string, subPath: string): EnumDef {
  const e = s.enums.find((e) => sameName(e.name, name));
  if (!e)
    throw new OpFailure(
      "ENUM_NOT_FOUND",
      `Enum '${name}' does not exist.${hint(name, s.enums.map((e) => e.name))} Create it first with addEnum.`,
      subPath,
    );
  return e;
}

function checkName(ctx: Ctx, name: string, kind: string, subPath: string) {
  const problem = identifierProblem(name);
  if (problem) throw new OpFailure("INVALID_NAME", `${kind} name '${name}' ${problem}.`, subPath);
  if (isReservedWord(name))
    ctx.warn(
      "RESERVED_WORD",
      `'${name}' is a reserved SQL word; it will always need quoting in hand-written SQL.`,
      subPath,
    );
}

/** Tables and enums share a namespace (in Postgres both are types). */
function assertTypeNameFree(s: Schema, name: string, subPath: string, exceptId?: Id) {
  const clash =
    s.tables.find((t) => t.id !== exceptId && sameName(t.name, name)) ??
    s.enums.find((e) => e.id !== exceptId && sameName(e.name, name));
  if (clash) {
    const kind = "columns" in clash ? "table" : "enum";
    throw new OpFailure("NAME_TAKEN", `A ${kind} named '${clash.name}' already exists.`, subPath);
  }
}

function assertColumnNameFree(t: Table, name: string, subPath: string, exceptId?: Id) {
  if (t.columns.some((c) => c.id !== exceptId && sameName(c.name, name)))
    throw new OpFailure("DUPLICATE_COLUMN", `Table '${t.name}' already has a column '${name}'.`, subPath);
}

/** `base`, truncated to the identifier limit and suffixed (_2, _3…) until free. */
function uniqueName(base: string, taken: string[]): string {
  const lower = new Set(taken.map((n) => n.toLowerCase()));
  const fit = (s: string, suffix = "") => s.slice(0, MAX_IDENTIFIER_LENGTH - suffix.length) + suffix;
  let candidate = fit(base);
  for (let n = 2; lower.has(candidate.toLowerCase()); n++) candidate = fit(base, `_${n}`);
  return candidate;
}

function resolveType(s: Schema, input: ColumnTypeInput, subPath: string): ColumnType {
  if (input.kind === "enum") return { kind: "enum", enumId: findEnum(s, input.enum, subPath).id };
  return { ...input };
}

function typeToInput(s: Schema, type: ColumnType): ColumnTypeInput {
  if (type.kind === "enum") {
    const e = s.enums.find((e) => e.id === type.enumId);
    return { kind: "enum", enum: e?.name ?? type.enumId };
  }
  return { ...type };
}

function buildColumn(s: Schema, spec: ColumnSpec, ctx: Ctx, subPath: string): Column {
  checkName(ctx, spec.name, "Column", `${subPath}.name`);
  const col: Column = {
    id: ctx.newId("col"),
    name: spec.name,
    type: resolveType(s, spec.type, `${subPath}.type`),
    nullable: spec.nullable ?? false,
    unique: spec.unique ?? false,
  };
  if (spec.default !== undefined) col.default = { ...spec.default };
  if (spec.comment !== undefined) col.comment = spec.comment;
  ctx.created.columns.add(col.id);
  ctx.touch(col.id);
  return col;
}

function replaceTable(s: Schema, table: Table): Schema {
  return { ...s, tables: s.tables.map((t) => (t.id === table.id ? table : t)) };
}

function sameIdSet(a: Id[], b: Id[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

function allIndexNames(s: Schema): string[] {
  return s.tables.flatMap((t) => t.indexes.map((i) => i.name));
}

// ---------------------------------------------------------------------------
// Op handlers
// ---------------------------------------------------------------------------

function applyOne(s: Schema, op: Op, ctx: Ctx): Schema {
  switch (op.op) {
    case "addTable":
      return addTable(s, op, ctx);
    case "dropTable":
      return dropTable(s, op, ctx);
    case "renameTable":
      return renameTable(s, op, ctx);
    case "addColumn":
      return addColumn(s, op, ctx);
    case "dropColumn":
      return dropColumn(s, op, ctx);
    case "renameColumn":
      return renameColumn(s, op, ctx);
    case "changeColumn":
      return changeColumn(s, op, ctx);
    case "addRelation":
      return addRelation(s, op, ctx);
    case "dropRelation":
      return dropRelation(s, op, ctx);
    case "addIndex":
      return addIndex(s, op, ctx);
    case "dropIndex":
      return dropIndex(s, op, ctx);
    case "addEnum":
      return addEnum(s, op, ctx);
    case "changeEnum":
      return changeEnum(s, op, ctx);
    case "dropEnum":
      return dropEnum(s, op, ctx);
  }
}

function addTable(s: Schema, op: OpOf<"addTable">, ctx: Ctx): Schema {
  checkName(ctx, op.name, "Table", "name");
  assertTypeNameFree(s, op.name, "name");

  const columns: Column[] = [];
  op.columns.forEach((spec, j) => {
    if (columns.some((c) => sameName(c.name, spec.name)))
      throw new OpFailure("DUPLICATE_COLUMN", `Column '${spec.name}' is listed twice.`, `columns[${j}].name`);
    columns.push(buildColumn(s, spec, ctx, `columns[${j}]`));
  });

  const pkNames =
    op.primaryKey ?? (columns.some((c) => sameName(c.name, "id")) ? ["id"] : []);
  const primaryKey: Id[] = [];
  pkNames.forEach((n, j) => {
    const col = columns.find((c) => sameName(c.name, n));
    if (!col)
      throw new OpFailure(
        "COLUMN_NOT_FOUND",
        `Primary key column '${n}' is not one of the new table's columns.${hint(n, columns.map((c) => c.name))}`,
        `primaryKey[${j}]`,
      );
    if (primaryKey.includes(col.id))
      throw new OpFailure("DUPLICATE_COLUMN", `Primary key lists '${n}' twice.`, `primaryKey[${j}]`);
    primaryKey.push(col.id);
  });
  if (primaryKey.length === 0)
    ctx.warn("NO_PRIMARY_KEY", `Table '${op.name}' has no primary key.`, "primaryKey");

  const table: Table = { id: ctx.newId("tbl"), name: op.name, columns, primaryKey, indexes: [] };
  if (op.comment !== undefined) table.comment = op.comment;
  ctx.created.tables.add(table.id);
  ctx.touch(table.id);
  return { ...s, tables: [...s.tables, table] };
}

function dropTable(s: Schema, op: OpOf<"dropTable">, ctx: Ctx): Schema {
  const t = findTable(s, op.table, "table");
  const incoming = s.relations.filter((r) => r.to.tableId === t.id && r.from.tableId !== t.id);
  if (incoming.length > 0) {
    const desc = incoming.map((r) => {
      const from = s.tables.find((x) => x.id === r.from.tableId)?.name ?? "?";
      return `'${r.name}' (from '${from}')`;
    });
    throw new OpFailure(
      "RELATION_DEPENDENCY",
      `Table '${t.name}' is referenced by ${desc.join(", ")}. Drop those relations first with dropRelation (and their FK columns if no longer needed).`,
      "table",
    );
  }
  const own = s.relations.filter((r) => r.from.tableId === t.id);
  if (own.length > 0)
    ctx.warn(
      "RELATIONS_DROPPED",
      `Dropping '${t.name}' also drops its foreign keys: ${quoteList(own.map((r) => r.name))}.`,
      "table",
    );
  ctx.touch(t.id);
  return {
    ...s,
    tables: s.tables.filter((x) => x.id !== t.id),
    relations: s.relations.filter((r) => r.from.tableId !== t.id),
  };
}

function renameTable(s: Schema, op: OpOf<"renameTable">, ctx: Ctx): Schema {
  const t = findTable(s, op.table, "table");
  checkName(ctx, op.to, "Table", "to");
  assertTypeNameFree(s, op.to, "to", t.id);
  ctx.touch(t.id);
  return replaceTable(s, { ...t, name: op.to });
}

function addColumn(s: Schema, op: OpOf<"addColumn">, ctx: Ctx): Schema {
  const t = findTable(s, op.table, "table");
  assertColumnNameFree(t, op.column.name, "column.name");
  const col = buildColumn(s, op.column, ctx, "column");

  let at = t.columns.length;
  if (op.after !== undefined) at = t.columns.indexOf(findColumn(t, op.after, "after")) + 1;
  const columns = [...t.columns.slice(0, at), col, ...t.columns.slice(at)];

  if (!ctx.created.tables.has(t.id) && !col.nullable && col.default === undefined)
    ctx.warn(
      "NOT_NULL_WITHOUT_DEFAULT",
      `Adding NOT NULL column '${t.name}.${col.name}' without a default will fail if '${t.name}' already has rows. Add a default or make it nullable.`,
      "column",
    );
  return replaceTable(s, { ...t, columns });
}

function dropColumn(s: Schema, op: OpOf<"dropColumn">, ctx: Ctx): Schema {
  const t = findTable(s, op.table, "table");
  const c = findColumn(t, op.column, "column");
  if (t.columns.length === 1)
    throw new OpFailure(
      "LAST_COLUMN",
      `Cannot drop '${c.name}': it is the only column of '${t.name}'. Use dropTable instead.`,
      "column",
    );
  if (t.primaryKey.includes(c.id))
    throw new OpFailure(
      "PRIMARY_KEY_DEPENDENCY",
      `Column '${t.name}.${c.name}' is part of the primary key. Remove it from the key first with changeColumn set.primaryKey: false.`,
      "column",
    );
  const rels = s.relations.filter(
    (r) =>
      (r.from.tableId === t.id && r.from.columnIds.includes(c.id)) ||
      (r.to.tableId === t.id && r.to.columnIds.includes(c.id)),
  );
  if (rels.length > 0)
    throw new OpFailure(
      "RELATION_DEPENDENCY",
      `Column '${t.name}.${c.name}' is used by relation(s) ${quoteList(rels.map((r) => r.name))}. Drop them first with dropRelation.`,
      "column",
    );

  const dropped = t.indexes.filter((i) => i.columns.includes(c.id));
  if (dropped.length > 0)
    ctx.warn(
      "INDEXES_DROPPED",
      `Dropping '${t.name}.${c.name}' also drops index(es) ${quoteList(dropped.map((i) => i.name))}.`,
      "column",
    );
  ctx.touch(t.id);
  return replaceTable(s, {
    ...t,
    columns: t.columns.filter((x) => x.id !== c.id),
    indexes: t.indexes.filter((i) => !i.columns.includes(c.id)),
  });
}

function renameColumn(s: Schema, op: OpOf<"renameColumn">, ctx: Ctx): Schema {
  const t = findTable(s, op.table, "table");
  const c = findColumn(t, op.column, "column");
  checkName(ctx, op.to, "Column", "to");
  assertColumnNameFree(t, op.to, "to", c.id);
  ctx.touch(c.id);
  return replaceTable(s, {
    ...t,
    columns: t.columns.map((x) => (x.id === c.id ? { ...c, name: op.to } : x)),
  });
}

function changeColumn(s: Schema, op: OpOf<"changeColumn">, ctx: Ctx): Schema {
  const t = findTable(s, op.table, "table");
  const c = findColumn(t, op.column, "column");
  const { set } = op;
  const isNew = ctx.created.columns.has(c.id);
  const next: Column = { ...c };

  if (set.type !== undefined) {
    next.type = resolveType(s, set.type, "set.type");
    if (!isNew && !deepEqual(next.type, c.type))
      ctx.warn(
        "TYPE_CHANGE",
        `Changing the type of existing column '${t.name}.${c.name}' may require converting or losing data.`,
        "set.type",
      );
  }
  if (set.unique !== undefined) next.unique = set.unique;
  if (set.default === null) delete next.default;
  else if (set.default !== undefined) next.default = { ...set.default };
  if (set.comment === null) delete next.comment;
  else if (set.comment !== undefined) next.comment = set.comment;

  let primaryKey = t.primaryKey;
  if (set.primaryKey === true && !primaryKey.includes(c.id)) {
    primaryKey = [...primaryKey, c.id];
    if (set.nullable === undefined) next.nullable = false; // keys are implicitly NOT NULL
  } else if (set.primaryKey === false) {
    primaryKey = primaryKey.filter((id) => id !== c.id);
  }

  if (set.nullable !== undefined) next.nullable = set.nullable;
  if (!isNew && c.nullable && !next.nullable && next.default === undefined)
    ctx.warn(
      "NOT_NULL_WITHOUT_DEFAULT",
      `Making '${t.name}.${c.name}' NOT NULL will fail if existing rows contain NULLs. Backfill or add a default.`,
      "set.nullable",
    );

  ctx.touch(c.id);
  return replaceTable(s, {
    ...t,
    primaryKey,
    columns: t.columns.map((x) => (x.id === c.id ? next : x)),
  });
}

function addRelation(s: Schema, op: OpOf<"addRelation">, ctx: Ctx): Schema {
  const fromT = findTable(s, op.from.table, "from.table");
  if (!op.from.columns)
    throw new OpFailure(
      "MISSING_FIELD",
      `from.columns is required: the foreign-key column(s) on '${fromT.name}'. Add the column first with addColumn if it does not exist.`,
      "from.columns",
    );
  const fromIds = op.from.columns.map((n, j) => findColumn(fromT, n, `from.columns[${j}]`).id);
  const toT = findTable(s, op.to.table, "to.table");
  const toIds = op.to.columns
    ? op.to.columns.map((n, j) => findColumn(toT, n, `to.columns[${j}]`).id)
    : toT.primaryKey;

  if (toIds.length === 0)
    throw new OpFailure(
      "NO_PRIMARY_KEY",
      `Table '${toT.name}' has no primary key; specify to.columns (a unique column) explicitly.`,
      "to",
    );
  if (fromIds.length !== toIds.length)
    throw new OpFailure(
      "COLUMN_COUNT_MISMATCH",
      `from.columns has ${fromIds.length} column(s) but the referenced key of '${toT.name}' has ${toIds.length}.`,
      "from.columns",
    );
  if (new Set(fromIds).size !== fromIds.length)
    throw new OpFailure("DUPLICATE_COLUMN", "from.columns lists the same column twice.", "from.columns");

  const dup = s.relations.find(
    (r) =>
      r.from.tableId === fromT.id &&
      r.to.tableId === toT.id &&
      sameIdSet(r.from.columnIds, fromIds) &&
      sameIdSet(r.to.columnIds, toIds),
  );
  if (dup)
    throw new OpFailure("DUPLICATE_RELATION", `This relation already exists as '${dup.name}'.`, "");

  const taken = s.relations.map((r) => r.name);
  let name: string;
  if (op.name !== undefined) {
    checkName(ctx, op.name, "Relation", "name");
    if (taken.some((n) => sameName(n, op.name!)))
      throw new OpFailure("NAME_TAKEN", `A relation named '${op.name}' already exists.`, "name");
    name = op.name;
  } else {
    const cols = fromIds.map((id) => fromT.columns.find((c) => c.id === id)!.name);
    name = uniqueName(`fk_${fromT.name}_${cols.join("_")}`, taken);
  }

  const rel: Relation = {
    id: ctx.newId("rel"),
    name,
    from: { tableId: fromT.id, columnIds: fromIds },
    to: { tableId: toT.id, columnIds: [...toIds] },
    onDelete: op.onDelete ?? "noAction",
    onUpdate: op.onUpdate ?? "noAction",
  };
  ctx.touch(rel.id);

  let next: Schema = { ...s, relations: [...s.relations, rel] };

  // 1-1: the FK side must be unique.
  if (op.cardinality === "1-1") {
    const ft = next.tables.find((t) => t.id === fromT.id)!;
    if (!isUniqueKey(ft, fromIds)) {
      if (fromIds.length === 1) {
        next = replaceTable(next, {
          ...ft,
          columns: ft.columns.map((c) => (c.id === fromIds[0] ? { ...c, unique: true } : c)),
        });
      } else {
        const cols = fromIds.map((id) => ft.columns.find((c) => c.id === id)!.name);
        const idx: Index = {
          id: ctx.newId("idx"),
          name: uniqueName(`uq_${ft.name}_${cols.join("_")}`, allIndexNames(next)),
          columns: fromIds,
          unique: true,
        };
        ctx.touch(idx.id);
        next = replaceTable(next, { ...ft, indexes: [...ft.indexes, idx] });
      }
      ctx.touch(...fromIds);
    }
  }
  return next;
}

/** N-N shorthand → junction table + two FKs + an index on the second FK. */
function expandManyToMany(s: Schema, op: OpOf<"addRelation">): Op[] {
  if (!op.through)
    throw new OpFailure(
      "MISSING_FIELD",
      `N-N relations need 'through': the name of the junction table to create (e.g. '${singularize(op.from.table)}_${op.to.table}').`,
      "through",
    );
  const a = findTable(s, op.from.table, "from.table");
  const b = findTable(s, op.to.table, "to.table");
  const pkOf = (t: Table, subPath: string): Column => {
    if (t.primaryKey.length === 0)
      throw new OpFailure("NO_PRIMARY_KEY", `Table '${t.name}' has no primary key.`, subPath);
    if (t.primaryKey.length > 1)
      throw new OpFailure(
        "COMPOSITE_KEY_UNSUPPORTED",
        `N-N shorthand needs a single-column primary key on '${t.name}'; create the junction table explicitly instead.`,
        subPath,
      );
    return t.columns.find((c) => c.id === t.primaryKey[0])!;
  };
  const aPk = pkOf(a, "from.table");
  const bPk = pkOf(b, "to.table");
  const aCol = `${singularize(a.name)}_${aPk.name}`;
  let bCol = `${singularize(b.name)}_${bPk.name}`;
  if (sameName(aCol, bCol)) bCol = `related_${bCol}`;

  const onDelete = op.onDelete ?? "cascade";
  const fk = (col: string, target: string): Op => ({
    op: "addRelation",
    from: { table: op.through!, columns: [col] },
    to: { table: target },
    onDelete,
    ...(op.onUpdate ? { onUpdate: op.onUpdate } : {}),
  });
  return [
    {
      op: "addTable",
      name: op.through,
      columns: [
        { name: aCol, type: typeToInput(s, aPk.type) },
        { name: bCol, type: typeToInput(s, bPk.type) },
      ],
      primaryKey: [aCol, bCol],
    },
    fk(aCol, a.name),
    fk(bCol, b.name),
    // The composite PK covers lookups by aCol; index bCol for reverse lookups.
    { op: "addIndex", table: op.through, columns: [bCol] },
  ];
}

function dropRelation(s: Schema, op: OpOf<"dropRelation">, ctx: Ctx): Schema {
  const rel = s.relations.find((r) => sameName(r.name, op.name));
  if (!rel)
    throw new OpFailure(
      "RELATION_NOT_FOUND",
      `Relation '${op.name}' does not exist.${hint(op.name, s.relations.map((r) => r.name))}`,
      "name",
    );
  ctx.touch(rel.id);
  return { ...s, relations: s.relations.filter((r) => r.id !== rel.id) };
}

function addIndex(s: Schema, op: OpOf<"addIndex">, ctx: Ctx): Schema {
  const t = findTable(s, op.table, "table");
  const cols = op.columns.map((n, j) => findColumn(t, n, `columns[${j}]`));
  const ids = cols.map((c) => c.id);
  if (new Set(ids).size !== ids.length)
    throw new OpFailure("DUPLICATE_COLUMN", "columns lists the same column twice.", "columns");
  const unique = op.unique ?? false;

  const dup = t.indexes.find(
    (i) => i.unique === unique && i.columns.length === ids.length && i.columns.every((id, k) => id === ids[k]),
  );
  if (dup) throw new OpFailure("DUPLICATE_INDEX", `An identical index already exists: '${dup.name}'.`, "columns");

  const taken = allIndexNames(s);
  let name: string;
  if (op.name !== undefined) {
    checkName(ctx, op.name, "Index", "name");
    if (taken.some((n) => sameName(n, op.name!)))
      throw new OpFailure("NAME_TAKEN", `An index named '${op.name}' already exists.`, "name");
    name = op.name;
  } else {
    name = uniqueName(`${unique ? "uq" : "idx"}_${t.name}_${cols.map((c) => c.name).join("_")}`, taken);
  }

  const idx: Index = { id: ctx.newId("idx"), name, columns: ids, unique };
  ctx.touch(idx.id);
  return replaceTable(s, { ...t, indexes: [...t.indexes, idx] });
}

function dropIndex(s: Schema, op: OpOf<"dropIndex">, ctx: Ctx): Schema {
  const t = findTable(s, op.table, "table");
  const idx = t.indexes.find((i) => sameName(i.name, op.name));
  if (!idx)
    throw new OpFailure(
      "INDEX_NOT_FOUND",
      `Index '${op.name}' does not exist on '${t.name}'.${hint(op.name, t.indexes.map((i) => i.name))}`,
      "name",
    );
  // Touch the columns: dropping a unique index can invalidate an FK target.
  ctx.touch(idx.id, ...idx.columns);
  return replaceTable(s, { ...t, indexes: t.indexes.filter((i) => i.id !== idx.id) });
}

function checkEnumValue(value: string, subPath: string) {
  const p = enumValueProblem(value);
  if (p) throw new OpFailure("INVALID_NAME", `Enum value '${value}' ${p}.`, subPath);
}

function addEnum(s: Schema, op: OpOf<"addEnum">, ctx: Ctx): Schema {
  checkName(ctx, op.name, "Enum", "name");
  assertTypeNameFree(s, op.name, "name");
  op.values.forEach((v, j) => {
    checkEnumValue(v, `values[${j}]`);
    if (op.values.indexOf(v) !== j)
      throw new OpFailure("DUPLICATE_VALUE", `Value '${v}' is listed twice.`, `values[${j}]`);
  });
  const e: EnumDef = { id: ctx.newId("enm"), name: op.name, values: [...op.values] };
  ctx.touch(e.id);
  return { ...s, enums: [...s.enums, e] };
}

function changeEnum(s: Schema, op: OpOf<"changeEnum">, ctx: Ctx): Schema {
  const e = findEnum(s, op.enum, "enum");
  if (!op.renameTo && !op.addValues?.length && !op.removeValues?.length && !op.renameValues?.length)
    throw new OpFailure(
      "MISSING_FIELD",
      "changeEnum must set at least one of renameTo, addValues, removeValues, renameValues.",
      "",
    );

  let name = e.name;
  if (op.renameTo !== undefined) {
    checkName(ctx, op.renameTo, "Enum", "renameTo");
    assertTypeNameFree(s, op.renameTo, "renameTo", e.id);
    name = op.renameTo;
  }

  const values = [...e.values];
  const renamed = new Map<string, string>();
  op.renameValues?.forEach(({ from, to }, j) => {
    const i = values.indexOf(from);
    if (i === -1)
      throw new OpFailure("VALUE_NOT_FOUND", `Enum '${e.name}' has no value '${from}'.${hint(from, values)}`, `renameValues[${j}].from`);
    checkEnumValue(to, `renameValues[${j}].to`);
    if (to !== from && values.includes(to))
      throw new OpFailure("DUPLICATE_VALUE", `Enum '${e.name}' already has value '${to}'.`, `renameValues[${j}].to`);
    values[i] = to;
    renamed.set(from, to);
  });
  op.removeValues?.forEach((v, j) => {
    const i = values.indexOf(v);
    if (i === -1)
      throw new OpFailure("VALUE_NOT_FOUND", `Enum '${e.name}' has no value '${v}'.${hint(v, values)}`, `removeValues[${j}]`);
    values.splice(i, 1);
  });
  op.addValues?.forEach((v, j) => {
    checkEnumValue(v, `addValues[${j}]`);
    if (values.includes(v))
      throw new OpFailure("DUPLICATE_VALUE", `Enum '${e.name}' already has value '${v}'.`, `addValues[${j}]`);
    values.push(v);
  });
  if (values.length === 0)
    throw new OpFailure("EMPTY_ENUM", `Enum '${e.name}' would have no values left.`, "removeValues");

  // Columns using this enum: follow renamed default values, and touch them so
  // a removed value still used as a default is attributed to this op.
  const tables = s.tables.map((t) => {
    let changed = false;
    const columns = t.columns.map((c) => {
      if (c.type.kind !== "enum" || c.type.enumId !== e.id) return c;
      ctx.touch(c.id);
      const d = c.default;
      if (d?.kind === "literal" && typeof d.value === "string" && renamed.has(d.value)) {
        changed = true;
        return { ...c, default: { kind: "literal" as const, value: renamed.get(d.value)! } };
      }
      return c;
    });
    return changed ? { ...t, columns } : t;
  });

  ctx.touch(e.id);
  return {
    ...s,
    tables,
    enums: s.enums.map((x) => (x.id === e.id ? { ...e, name, values } : x)),
  };
}

function dropEnum(s: Schema, op: OpOf<"dropEnum">, ctx: Ctx): Schema {
  const e = findEnum(s, op.enum, "enum");
  const users = s.tables.flatMap((t) =>
    t.columns
      .filter((c) => c.type.kind === "enum" && c.type.enumId === e.id)
      .map((c) => `${t.name}.${c.name}`),
  );
  if (users.length > 0)
    throw new OpFailure(
      "ENUM_IN_USE",
      `Enum '${e.name}' is used by ${quoteList(users)}. Change or drop those columns first.`,
      "enum",
    );
  ctx.touch(e.id);
  return { ...s, enums: s.enums.filter((x) => x.id !== e.id) };
}
