import { applySpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import type { SpecExtras } from "@/core/spec/types";
import type { OpError, OpWarning } from "@/core/ops/issues";
import { diffSchemas } from "@/core/ops/changes";
import type { SchemaChanges } from "@/core/ops/changes";
import type { Schema } from "@/core/schema/types";
import type { RelationEdge, SchemaNode } from "./graph";

/**
 * Draft review: preview a batch of ops on top of the current schema without
 * applying it. Removed entities are merged back in so they can be shown struck
 * through; everything is annotated with its change kind for colouring.
 */

export type ReviewPreview =
  | { ok: true; before: Schema; after: Schema; merged: Schema; changes: SchemaChanges; warnings: OpWarning[] }
  | { ok: false; errors: OpError[] };

/** `after` plus the tables, columns, relations and enums that `before` had and `after` lost. */
export function mergeForReview(before: Schema, after: Schema): Schema {
  const afterTables = new Map(after.tables.map((t) => [t.id, t]));
  const tables = after.tables.map((t) => {
    const prev = before.tables.find((p) => p.id === t.id);
    if (!prev) return t;
    const kept = new Set(t.columns.map((c) => c.id));
    const removedCols = prev.columns.filter((c) => !kept.has(c.id));
    const keptIdx = new Set(t.indexes.map((i) => i.id));
    const removedIdx = prev.indexes.filter((i) => !keptIdx.has(i.id));
    return removedCols.length || removedIdx.length
      ? { ...t, columns: [...t.columns, ...removedCols], indexes: [...t.indexes, ...removedIdx] }
      : t;
  });
  for (const t of before.tables) if (!afterTables.has(t.id)) tables.push(t);

  const tableIds = new Set(tables.map((t) => t.id));
  const relIds = new Set(after.relations.map((r) => r.id));
  const relations = [
    ...after.relations,
    ...before.relations.filter((r) => !relIds.has(r.id) && tableIds.has(r.from.tableId) && tableIds.has(r.to.tableId)),
  ];
  const enumIds = new Set(after.enums.map((e) => e.id));
  const enums = [...after.enums, ...before.enums.filter((e) => !enumIds.has(e.id))];

  return { ...after, tables, relations, enums };
}

/** Previews a draft (any module's ops) on top of the current spec; the canvas shows its database part. */
export function previewOps(before: Schema, ops: SpecOp[], extras: SpecExtras = emptyExtras()): ReviewPreview {
  const r = applySpecOps(joinSpec(before, extras), ops);
  if (!r.ok) return { ok: false, errors: r.errors };
  const after = r.spec.database;
  return {
    ok: true,
    before,
    after,
    merged: mergeForReview(before, after),
    changes: diffSchemas(before, after),
    warnings: r.warnings,
  };
}

export function annotateNodes(nodes: SchemaNode[], changes: SchemaChanges): SchemaNode[] {
  return nodes.map((n) => {
    if (n.type === "enum") {
      const change = changes.enums[n.id];
      return change ? { ...n, data: { ...n.data, change } } : n;
    }
    const change = changes.tables[n.id];
    const columns = n.data.columns.map((c) => {
      const cc = changes.columns[c.id];
      return cc ? { ...c, change: cc } : c;
    });
    return { ...n, data: { ...n.data, columns, ...(change ? { change } : {}) } };
  });
}

export function annotateEdges(edges: RelationEdge[], changes: SchemaChanges): RelationEdge[] {
  return edges.map((e) => {
    const change = e.data?.relationId ? changes.relations[e.data.relationId] : undefined;
    return change && e.data ? { ...e, data: { ...e.data, change } } : e;
  });
}
