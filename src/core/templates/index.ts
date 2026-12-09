import { applyOps } from "../ops/apply";
import type { IdGen } from "../schema/ids";
import { emptySchema } from "../schema/types";
import type { Dialect, Schema } from "../schema/types";
import { TEMPLATE_DEFS } from "./catalog";
import type { TemplateDef } from "./catalog";

/** Starter schemas: SaaS multi-tenant, e-commerce, CRM, blog and booking. */

export type TemplateMeta = Omit<TemplateDef, "ops">;
export type TemplateId = string;

export const TEMPLATES: TemplateMeta[] = TEMPLATE_DEFS.map(({ ops: _ops, ...meta }) => meta);

export function findTemplate(id: unknown): TemplateMeta | undefined {
  return typeof id === "string" ? TEMPLATES.find((t) => t.id === id) : undefined;
}

export class TemplateError extends Error {}

/** Builds a template for `dialect` through applyOps (fresh ids unless `newId` is given). */
export function buildTemplate(id: TemplateId, dialect: Dialect, options: { newId?: IdGen } = {}): Schema {
  const def = TEMPLATE_DEFS.find((t) => t.id === id);
  if (!def) throw new TemplateError(`Unknown template "${id}".`);
  const result = applyOps(emptySchema(dialect), def.ops(dialect), options);
  if (!result.ok) {
    // A template that doesn't validate is a bug; the unit tests guard against it.
    throw new TemplateError(`Template "${id}" is invalid: ${result.errors[0]?.message ?? "unknown error"}`);
  }
  return result.schema;
}

export interface TemplateStats {
  tables: string[];
  relations: number;
  enums: number;
}

const statsCache = new Map<string, TemplateStats>();

/** Table names and counts for a gallery card (cached; the shape is dialect-independent). */
export function templateStats(id: TemplateId): TemplateStats {
  const cached = statsCache.get(id);
  if (cached) return cached;
  const s = buildTemplate(id, "postgres");
  const stats = { tables: s.tables.map((t) => t.name), relations: s.relations.length, enums: s.enums.length };
  statsCache.set(id, stats);
  return stats;
}

export function templateOpCount(id: TemplateId, dialect: Dialect): number {
  return TEMPLATE_DEFS.find((t) => t.id === id)?.ops(dialect).length ?? 0;
}
