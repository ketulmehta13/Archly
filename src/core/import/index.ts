import { applyOps } from "../ops/apply";
import { describeOp } from "../ops/describe";
import type { Op } from "../ops/types";
import { emptySchema } from "../schema/types";
import type { Dialect, Schema } from "../schema/types";
import { parsePrisma } from "./prisma";
import { MAX_IMPORT_BYTES, parseSql } from "./sql";

export { parseSql, MAX_IMPORT_BYTES } from "./sql";
export { parsePrisma } from "./prisma";
export type { ParsedImport } from "./sql";

export const IMPORT_FORMATS = ["sql", "prisma"] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export interface ImportResult {
  schema: Schema;
  ops: Op[];
  warnings: string[];
  /** Ops that were rejected by validation and left out. */
  skipped: number;
}

export class ImportError extends Error {}

/**
 * Parses SQL or Prisma into ops, then builds a schema from scratch by applying
 * them one at a time: an op the validator rejects is skipped with a warning
 * instead of failing the whole import.
 */
export function importSchema(text: string, format: ImportFormat, dialect?: Dialect): ImportResult {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES)
    throw new ImportError(`Input is larger than ${MAX_IMPORT_BYTES / 1024} KB.`);
  if (!text.trim()) throw new ImportError("Nothing to import.");

  const parsed = format === "prisma" ? parsePrisma(text, dialect) : parseSql(text, dialect);
  const warnings = [...parsed.warnings];
  let schema = emptySchema(parsed.dialect);
  const applied: Op[] = [];
  let skipped = 0;

  for (const op of parsed.ops) {
    const r = applyOps(schema, [op]);
    if (r.ok) {
      schema = r.schema;
      applied.push(op);
    } else {
      skipped++;
      warnings.push(`Skipped "${describeOp(op)}": ${r.errors[0]?.message ?? "invalid"}`);
    }
  }
  if (schema.tables.length === 0 && schema.enums.length === 0)
    throw new ImportError(warnings[0] ?? "No tables found in the input.");

  return { schema, ops: applied, warnings, skipped };
}
