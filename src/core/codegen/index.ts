import type { Schema } from "../schema/types";
import { generateMongoose } from "./mongoose";
import { generatePrisma } from "./prisma";
import { generateSql } from "./sql";

export { generateSql } from "./sql";
export { generatePrisma } from "./prisma";
export { generateMongoose } from "./mongoose";
export { generateMigration } from "./migration";
export type { Migration } from "./migration";

export const EXPORT_FORMATS = ["sql", "prisma", "mongoose", "json"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_META: Record<ExportFormat, { label: string; filename: string; mime: string; language: string }> = {
  sql: { label: "SQL DDL", filename: "schema.sql", mime: "application/sql", language: "sql" },
  prisma: { label: "Prisma", filename: "schema.prisma", mime: "text/plain", language: "prisma" },
  mongoose: { label: "Mongoose", filename: "models.ts", mime: "text/typescript", language: "typescript" },
  json: { label: "DraftDB JSON", filename: "schema.draftdb.json", mime: "application/json", language: "json" },
};

export function exportSchema(schema: Schema, format: ExportFormat): string {
  switch (format) {
    case "sql":
      return generateSql(schema);
    case "prisma":
      return generatePrisma(schema);
    case "mongoose":
      return generateMongoose(schema);
    case "json":
      return `${JSON.stringify(schema, null, 2)}\n`;
  }
}
