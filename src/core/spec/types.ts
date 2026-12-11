import { z } from "zod";
import { backendSchema, emptyBackend } from "../modules/backend/schema";
import type { Backend } from "../modules/backend/schema";
import { idString } from "../modules/common";
import type { ModuleId } from "../modules/common";
import { defaultDesign, designSchema } from "../modules/design/schema";
import type { Design } from "../modules/design/schema";
import { emptyFrontend, frontendSchema } from "../modules/frontend/schema";
import type { Frontend } from "../modules/frontend/schema";
import { emptyRequirements, requirementsSchema } from "../modules/requirements/schema";
import type { Requirements } from "../modules/requirements/schema";
import type { Schema } from "../schema/types";

/**
 * The project spec: one JSON document with a section per module. `database`
 * is the existing schema model, unchanged, so every database feature (codegen,
 * migrations, lint, import) keeps working on `spec.database`.
 *
 * Storage keeps `database` where it always was (the project's
 * `currentSchema`) and stores everything else beside it as `SpecExtras`. A
 * project saved before modules existed simply has no extras: `migrateExtras`
 * fills in empty sections, so old projects open with no data loss.
 */

export const SPEC_VERSION = 2 as const;

/** Links a database table (by id) to the features and roles it serves. */
export const tableTagsSchema = z.strictObject({
  features: z.array(idString).max(100),
  roles: z.array(idString).max(50),
});
export type TableTags = z.infer<typeof tableTagsSchema>;

export interface Spec {
  specVersion: typeof SPEC_VERSION;
  requirements: Requirements;
  database: Schema;
  /** Database module: table id → linked feature and role ids. */
  tableTags: Record<string, TableTags>;
  backend: Backend;
  frontend: Frontend;
  design: Design;
}

/** Every section except the database schema: what is stored beside `currentSchema`. */
export type SpecExtras = Omit<Spec, "database">;

export const specExtrasSchema = z.strictObject({
  specVersion: z.literal(SPEC_VERSION),
  requirements: requirementsSchema,
  tableTags: z.record(z.string().max(64), tableTagsSchema),
  backend: backendSchema,
  frontend: frontendSchema,
  design: designSchema,
});

export function emptyExtras(): SpecExtras {
  return {
    specVersion: SPEC_VERSION,
    requirements: emptyRequirements(),
    tableTags: {},
    backend: emptyBackend(),
    frontend: emptyFrontend(),
    design: defaultDesign(),
  };
}

export const joinSpec = (database: Schema, extras: SpecExtras): Spec => ({ ...extras, database });

export function splitSpec(spec: Spec): { schema: Schema; extras: SpecExtras } {
  const { database, ...extras } = spec;
  return { schema: database, extras };
}

/** Which module a section key belongs to (tableTags is part of the database module). */
export const SECTION_MODULE: Record<keyof Omit<Spec, "specVersion">, ModuleId> = {
  requirements: "requirements",
  database: "database",
  tableTags: "database",
  backend: "backend",
  frontend: "frontend",
  design: "design",
};
