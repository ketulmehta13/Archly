import type { Id, Schema } from "../schema/types";
import { deepEqual } from "../util";

/**
 * Id-based diff of two schemas. Drives draft review colouring
 * (green = added, red = removed, amber = modified) and is the foundation of
 * the migration diff. Because entities have stable ids, a rename shows up as
 * "modified", not as remove + add.
 */

export type ChangeKind = "added" | "removed" | "modified";
export type ChangeMap = Record<Id, ChangeKind>;

export interface SchemaChanges {
  tables: ChangeMap;
  columns: ChangeMap;
  relations: ChangeMap;
  indexes: ChangeMap;
  enums: ChangeMap;
}

function diffById<T extends { id: Id }>(
  before: T[],
  after: T[],
  isModified: (a: T, b: T) => boolean = (a, b) => a !== b && !deepEqual(a, b),
): ChangeMap {
  const out: ChangeMap = {};
  const prev = new Map(before.map((x) => [x.id, x]));
  const next = new Map(after.map((x) => [x.id, x]));
  for (const [id, b] of next) {
    const a = prev.get(id);
    if (!a) out[id] = "added";
    else if (isModified(a, b)) out[id] = "modified";
  }
  for (const id of prev.keys()) if (!next.has(id)) out[id] = "removed";
  return out;
}

export function diffSchemas(before: Schema, after: Schema): SchemaChanges {
  const columns: ChangeMap = {};
  const indexes: ChangeMap = {};
  const beforeTables = new Map(before.tables.map((t) => [t.id, t]));

  for (const t of after.tables) {
    const prev = beforeTables.get(t.id);
    Object.assign(columns, diffById(prev?.columns ?? [], t.columns));
    Object.assign(indexes, diffById(prev?.indexes ?? [], t.indexes));
  }
  const afterIds = new Set(after.tables.map((t) => t.id));
  for (const t of before.tables) {
    if (afterIds.has(t.id)) continue;
    for (const c of t.columns) columns[c.id] = "removed";
    for (const i of t.indexes) indexes[i.id] = "removed";
  }

  return {
    tables: diffById(before.tables, after.tables),
    columns,
    relations: diffById(before.relations, after.relations),
    indexes,
    enums: diffById(before.enums, after.enums),
  };
}

export function isEmptyChange(c: SchemaChanges): boolean {
  return Object.values(c).every((m) => Object.keys(m).length === 0);
}

export interface ChangeSummary {
  added: number;
  removed: number;
  modified: number;
  /** e.g. ["+2 tables", "~1 column", "−1 relation"]. */
  parts: string[];
}

const ENTITY_LABEL: Record<keyof SchemaChanges, [string, string]> = {
  tables: ["table", "tables"],
  columns: ["column", "columns"],
  relations: ["relation", "relations"],
  indexes: ["index", "indexes"],
  enums: ["enum", "enums"],
};

const SIGN: Record<ChangeKind, string> = { added: "+", removed: "−", modified: "~" };

/**
 * Counts for badges and one-line summaries ("+2 tables · ~1 column"). Unlike
 * the raw diff, it counts a table as modified only when the table itself
 * changed (name, comment, primary key), and ignores the columns and indexes of
 * tables that were added or dropped wholesale, so nothing is double-counted.
 */
export function summarizeDiff(before: Schema, after: Schema, changes = diffSchemas(before, after)): ChangeSummary {
  const out: ChangeSummary = { added: 0, removed: 0, modified: 0, parts: [] };
  const beforeTables = new Map(before.tables.map((t) => [t.id, t]));
  const afterTables = new Map(after.tables.map((t) => [t.id, t]));
  const inBoth = (tableId: Id) => beforeTables.has(tableId) && afterTables.has(tableId);
  const ownerOf = (schema: Schema, kind: "columns" | "indexes") => {
    const m = new Map<Id, Id>();
    for (const t of schema.tables) for (const x of t[kind]) m.set(x.id, t.id);
    return m;
  };

  const tables: ChangeMap = {};
  for (const [id, kind] of Object.entries(changes.tables)) {
    if (kind !== "modified") tables[id] = kind;
    else {
      const a = beforeTables.get(id)!;
      const b = afterTables.get(id)!;
      if (a.name !== b.name || a.comment !== b.comment || !deepEqual(a.primaryKey, b.primaryKey)) tables[id] = kind;
    }
  }
  const scoped = (kind: "columns" | "indexes") => {
    const owners = new Map([...ownerOf(before, kind), ...ownerOf(after, kind)]);
    return Object.fromEntries(
      Object.entries(changes[kind]).filter(([id]) => inBoth(owners.get(id) ?? "")),
    ) as ChangeMap;
  };
  const counted: SchemaChanges = {
    tables,
    columns: scoped("columns"),
    relations: changes.relations,
    indexes: scoped("indexes"),
    enums: changes.enums,
  };

  for (const key of Object.keys(ENTITY_LABEL) as (keyof SchemaChanges)[]) {
    const counts: Record<ChangeKind, number> = { added: 0, removed: 0, modified: 0 };
    for (const kind of Object.values(counted[key])) counts[kind]++;
    for (const kind of ["added", "modified", "removed"] as const) {
      const n = counts[kind];
      if (!n) continue;
      out[kind] += n;
      out.parts.push(`${SIGN[kind]}${n} ${ENTITY_LABEL[key][n === 1 ? 0 : 1]}`);
    }
  }
  return out;
}
