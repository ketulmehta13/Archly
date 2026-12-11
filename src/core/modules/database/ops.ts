import { z } from "zod";
import { applyOps } from "../../ops/apply";
import type { OpError, OpWarning } from "../../ops/issues";
import { opSchema, OP_KINDS } from "../../ops/types";
import type { Op } from "../../ops/types";
import { sameName } from "../../schema/naming";
import type { Spec, TableTags } from "../../spec/types";
import { findItem, nameInput, runModuleOps, uniq } from "../common";
import type { ModuleContext } from "../common";

/**
 * The database module: the existing schema ops (unchanged, applied by the
 * existing `applyOps` as one batch) plus `tagTable`, which links a table to the
 * requirement features and roles it serves. Tags are keyed by table id, so they
 * survive renames; tags of dropped tables are removed with the table.
 */

export const tagTableOp = z.strictObject({
  op: z.literal("tagTable"),
  table: nameInput,
  /** Feature names (or ids). Replaces the table's feature tags. */
  features: z.array(nameInput).max(100).optional(),
  /** Role names (or ids). Replaces the table's role tags. */
  roles: z.array(nameInput).max(50).optional(),
});
export type TagTableOp = z.infer<typeof tagTableOp>;

export type DatabaseOp = Op | TagTableOp;
export const DATABASE_OP_KINDS: readonly string[] = [...OP_KINDS, "tagTable"];
export const databaseOpSchema = z.union([opSchema, tagTableOp]);

export const isSchemaOp = (op: { op: string }): op is Op => op.op !== "tagTable";

/** Re-points an issue produced for a sub-batch at the op's index in the full batch. */
export function reindex<T extends OpError | OpWarning>(issue: T, indexOf: (i: number) => number): T {
  if (issue.opIndex < 0) return issue;
  const index = indexOf(issue.opIndex);
  return { ...issue, opIndex: index, path: issue.path.replace(/^ops\[\d+\]/, `ops[${index}]`) };
}

export interface SectionResult {
  spec: Spec;
  errors: OpError[];
  warnings: OpWarning[];
}

export function applyDatabaseSection(
  spec: Spec,
  ops: readonly DatabaseOp[],
  indexOf: (i: number) => number,
  ctx: ModuleContext,
): SectionResult {
  const schemaOps: Op[] = [];
  const schemaIdx: number[] = [];
  const tagOps: TagTableOp[] = [];
  const tagIdx: number[] = [];
  ops.forEach((op, i) => {
    if (isSchemaOp(op)) {
      schemaOps.push(op);
      schemaIdx.push(i);
    } else {
      tagOps.push(op);
      tagIdx.push(i);
    }
  });

  let next = spec;
  const errors: OpError[] = [];
  const warnings: OpWarning[] = [];

  if (schemaOps.length) {
    const r = applyOps(spec.database, schemaOps, { newId: ctx.newId });
    const map = (i: number) => indexOf(schemaIdx[i]!);
    warnings.push(...r.warnings.map((w) => reindex(w, map)));
    if (!r.ok) errors.push(...r.errors.map((e) => reindex(e, map)));
    else if (r.schema !== spec.database)
      next = { ...next, database: r.schema, tableTags: pruneTags(next.tableTags, r.schema) };
  }

  if (tagOps.length) {
    const r = runModuleOps(
      next.tableTags,
      tagOps,
      (tags, op) => {
        const table = next.database.tables.find((t) => t.id === op.table || sameName(t.name, op.table));
        if (!table) findItem(next.database.tables, op.table, "Table", "table");
        const id = table!.id;
        const prev: TableTags = tags[id] ?? { features: [], roles: [] };
        const features = op.features
          ? uniq(op.features.map((f, j) => findItem(next.requirements.features, f, "Feature", `features[${j}]`).id))
          : prev.features;
        const roles = op.roles
          ? uniq(op.roles.map((r, j) => findItem(next.requirements.roles, r, "Role", `roles[${j}]`).id))
          : prev.roles;
        const out = { ...tags };
        if (features.length || roles.length) out[id] = { features, roles };
        else delete out[id];
        return out;
      },
      (i) => indexOf(tagIdx[i]!),
    );
    warnings.push(...r.warnings);
    if (!r.ok) errors.push(...r.errors);
    next = { ...next, tableTags: r.section };
  }

  return { spec: next, errors, warnings };
}

/** Drops tags for tables that no longer exist. */
export function pruneTags(tags: Record<string, TableTags>, schema: Spec["database"]): Record<string, TableTags> {
  const ids = new Set(schema.tables.map((t) => t.id));
  if (Object.keys(tags).every((k) => ids.has(k))) return tags;
  return Object.fromEntries(Object.entries(tags).filter(([k]) => ids.has(k)));
}
