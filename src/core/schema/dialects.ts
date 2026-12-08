import type { ColumnType, Dialect, EnumDef } from "./types";

export const DIALECT_LABEL: Record<Dialect, string> = {
  postgres: "PostgreSQL",
  mysql: "MySQL",
};

const INTEGER_KINDS = new Set(["smallint", "int", "bigint"]);
const TEMPORAL_KINDS = new Set(["date", "time", "timestamp"]);
const NUMERIC_KINDS = new Set(["smallint", "int", "bigint", "decimal", "float", "double"]);

export const isIntegerType = (t: ColumnType) => INTEGER_KINDS.has(t.kind);
export const isTemporalType = (t: ColumnType) => TEMPORAL_KINDS.has(t.kind);
export const isNumericType = (t: ColumnType) => NUMERIC_KINDS.has(t.kind);

/** Types MySQL cannot index (or give literal defaults) without a prefix length. */
const MYSQL_BLOB_KINDS = new Set(["text", "json", "binary"]);

const LIMITS = {
  postgres: { maxVarchar: 10_485_760, maxPrecision: 1000, maxScale: 1000 },
  mysql: { maxVarchar: 65_535, maxPrecision: 65, maxScale: 30 },
} as const;

/** Problems with a type in a dialect, independent of the column using it. */
export function typeProblem(dialect: Dialect, type: ColumnType): string | null {
  const limits = LIMITS[dialect];
  const label = DIALECT_LABEL[dialect];
  switch (type.kind) {
    case "string":
      if (!Number.isInteger(type.length) || type.length < 1)
        return "string length must be a positive integer";
      if (type.length > limits.maxVarchar)
        return `${label} varchar length cannot exceed ${limits.maxVarchar}; use text instead`;
      return null;
    case "decimal":
      if (!Number.isInteger(type.precision) || type.precision < 1)
        return "decimal precision must be a positive integer";
      if (type.precision > limits.maxPrecision)
        return `${label} decimal precision cannot exceed ${limits.maxPrecision}`;
      if (!Number.isInteger(type.scale) || type.scale < 0 || type.scale > type.precision)
        return "decimal scale must be an integer between 0 and the precision";
      if (type.scale > limits.maxScale)
        return `${label} decimal scale cannot exceed ${limits.maxScale}`;
      return null;
    case "timestamp":
      if (type.withTimezone && dialect === "mysql")
        return "MySQL has no time-zone-aware timestamp; use withTimezone: false";
      return null;
    default:
      return null;
  }
}

/** Whether a column of this type can be part of an index / unique constraint. */
export function isIndexable(dialect: Dialect, type: ColumnType): boolean {
  return !(dialect === "mysql" && MYSQL_BLOB_KINDS.has(type.kind));
}

/** Whether a column of this type may have a non-null literal default. */
export function allowsLiteralDefault(dialect: Dialect, type: ColumnType): boolean {
  if (type.kind === "binary") return false;
  return !(dialect === "mysql" && MYSQL_BLOB_KINDS.has(type.kind));
}

/**
 * FK columns must have comparable types. String lengths may differ (both
 * dialects accept it); everything else must match exactly.
 */
export function fkTypesCompatible(a: ColumnType, b: ColumnType): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "decimal":
      return b.kind === "decimal" && a.precision === b.precision && a.scale === b.scale;
    case "timestamp":
      return b.kind === "timestamp" && a.withTimezone === b.withTimezone;
    case "enum":
      return b.kind === "enum" && a.enumId === b.enumId;
    default:
      return true;
  }
}

/** Human-readable type, used in error messages and the UI. */
export function describeType(type: ColumnType, enums: EnumDef[] = []): string {
  switch (type.kind) {
    case "string":
      return `string(${type.length})`;
    case "decimal":
      return `decimal(${type.precision},${type.scale})`;
    case "timestamp":
      return type.withTimezone ? "timestamptz" : "timestamp";
    case "enum":
      return `enum(${enums.find((e) => e.id === type.enumId)?.name ?? type.enumId})`;
    default:
      return type.kind;
  }
}
