import { backendSchema, emptyBackend } from "../modules/backend/schema";
import { defaultDesign, designSchema } from "../modules/design/schema";
import { emptyFrontend, frontendSchema } from "../modules/frontend/schema";
import { emptyRequirements, requirementsSchema } from "../modules/requirements/schema";
import { emptySchema } from "../schema/types";
import type { Dialect, Schema } from "../schema/types";
import { schemaSchema } from "../schema/zod";
import { joinSpec, SPEC_VERSION, tableTagsSchema } from "./types";
import type { Spec, SpecExtras, TableTags } from "./types";

/**
 * Spec migrations. Version 1 was a bare database schema (`formatVersion: 1`,
 * what DraftDB stored and exported); version 2 is the module spec. Migration is
 * done on read, so stored records never need a batch rewrite:
 *
 *  - v1 schema          → its schema becomes `spec.database`, other sections empty
 *  - v2 extras / spec   → each section validated on its own; a section that
 *                         fails validation is replaced by an empty one and
 *                         reported in `dropped`, so one bad section never
 *                         hides the rest of the project.
 */

export interface MigrationResult<T> {
  value: T;
  /** The input was older than the current spec version. */
  migrated: boolean;
  /** Section names that were invalid and reset to their defaults. */
  dropped: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Extras stored beside a project's schema (undefined for projects saved before modules existed). */
export function migrateExtras(raw: unknown): MigrationResult<SpecExtras> {
  const dropped: string[] = [];
  const src = isObject(raw) ? raw : {};
  const section = <T>(key: string, parse: (v: unknown) => { success: boolean; data?: T }, fallback: () => T): T => {
    if (src[key] === undefined) return fallback();
    const r = parse(src[key]);
    if (r.success) return r.data as T;
    dropped.push(key);
    return fallback();
  };
  const tableTags: Record<string, TableTags> = {};
  if (isObject(src.tableTags))
    for (const [id, tags] of Object.entries(src.tableTags)) {
      const r = tableTagsSchema.safeParse(tags);
      if (r.success) tableTags[id] = r.data;
      else if (!dropped.includes("tableTags")) dropped.push("tableTags");
    }
  const value: SpecExtras = {
    specVersion: SPEC_VERSION,
    requirements: section("requirements", (v) => requirementsSchema.safeParse(v), emptyRequirements),
    tableTags,
    backend: section("backend", (v) => backendSchema.safeParse(v), emptyBackend),
    frontend: section("frontend", (v) => frontendSchema.safeParse(v), emptyFrontend),
    design: section("design", (v) => designSchema.safeParse(v), defaultDesign),
  };
  return { value, migrated: src.specVersion !== SPEC_VERSION, dropped };
}

/**
 * Any stored or imported document → a current spec. Accepts a full spec, a
 * bare v1 schema, or null (an empty spec in `dialect`). Returns null only when
 * the database part is unusable, because that is the one section we cannot
 * invent.
 */
export function migrateSpec(raw: unknown, dialect: Dialect = "postgres"): MigrationResult<Spec> | null {
  if (raw === null || raw === undefined)
    return { value: joinSpec(emptySchema(dialect), migrateExtras(undefined).value), migrated: false, dropped: [] };
  if (!isObject(raw)) return null;

  // v1: a bare schema.
  if (raw.formatVersion === 1 && raw.specVersion === undefined) {
    const db = schemaSchema.safeParse(raw);
    if (!db.success) return null;
    return { value: joinSpec(db.data, migrateExtras(undefined).value), migrated: true, dropped: [] };
  }

  // v2: a spec with a database section.
  const db = schemaSchema.safeParse(raw.database ?? emptySchema(dialect));
  if (!db.success) return null;
  const extras = migrateExtras(raw);
  return { value: joinSpec(db.data as Schema, extras.value), migrated: extras.migrated, dropped: extras.dropped };
}
