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
