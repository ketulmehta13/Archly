import type { Id, Relation, Schema, Table } from "./types";
import { isUniqueKey } from "./validate";

/**
 * Cardinality is derived, never stored:
 *  - 1-1: the FK columns are unique on the child table
 *  - 1-N: any other FK
 *  - N-N: a junction table whose primary key is exactly its two FKs
 */

export function relationCardinality(schema: Schema, rel: Relation): "1-1" | "1-N" {
  const child = schema.tables.find((t) => t.id === rel.from.tableId);
  return child && isUniqueKey(child, rel.from.columnIds) ? "1-1" : "1-N";
}

export interface ManyToMany {
  junctionTableId: Id;
  relationIds: [Id, Id];
  /** The two tables linked through the junction. */
  tableIds: [Id, Id];
}

export function junctionInfo(schema: Schema, table: Table): ManyToMany | null {
  const out = schema.relations.filter((r) => r.from.tableId === table.id);
  if (out.length !== 2) return null;
  const [a, b] = out as [Relation, Relation];
  const fkCols = [...a.from.columnIds, ...b.from.columnIds];
  if (new Set(fkCols).size !== fkCols.length) return null;

  const pk = new Set(table.primaryKey);
  if (pk.size !== fkCols.length || !fkCols.every((id) => pk.has(id))) return null;

  // Any extra columns must be metadata (defaulted or nullable), e.g. created_at.
  const extras = table.columns.filter((c) => !pk.has(c.id));
  if (extras.some((c) => !c.nullable && c.default === undefined)) return null;

  return {
    junctionTableId: table.id,
    relationIds: [a.id, b.id],
    tableIds: [a.to.tableId, b.to.tableId],
  };
}

export function findManyToMany(schema: Schema): ManyToMany[] {
  return schema.tables
    .map((t) => junctionInfo(schema, t))
    .filter((m): m is ManyToMany => m !== null);
}
