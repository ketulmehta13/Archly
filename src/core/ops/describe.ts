import type { ColumnTypeInput, Op } from "./types";

/** One-line, human-readable summaries of ops for chat, review and history. */

export function describeTypeInput(t: ColumnTypeInput): string {
  switch (t.kind) {
    case "string":
      return `string(${t.length})`;
    case "decimal":
      return `decimal(${t.precision},${t.scale})`;
    case "timestamp":
      return t.withTimezone ? "timestamptz" : "timestamp";
    case "enum":
      return `enum(${t.enum})`;
    default:
      return t.kind;
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function describeOp(op: Op): string {
  switch (op.op) {
    case "addTable":
      return `Add table ${op.name} (${plural(op.columns.length, "column")})`;
    case "dropTable":
      return `Drop table ${op.table}`;
    case "renameTable":
      return `Rename table ${op.table} → ${op.to}`;
    case "addColumn":
      return `Add column ${op.table}.${op.column.name} ${describeTypeInput(op.column.type)}`;
    case "dropColumn":
      return `Drop column ${op.table}.${op.column}`;
    case "renameColumn":
      return `Rename column ${op.table}.${op.column} → ${op.to}`;
    case "changeColumn": {
      const s = op.set;
      const bits: string[] = [];
      if (s.type) bits.push(`type ${describeTypeInput(s.type)}`);
      if (s.nullable !== undefined) bits.push(s.nullable ? "nullable" : "not null");
      if (s.unique !== undefined) bits.push(s.unique ? "unique" : "not unique");
      if (s.primaryKey !== undefined) bits.push(s.primaryKey ? "in primary key" : "out of primary key");
      if (s.default !== undefined) bits.push(s.default === null ? "no default" : "new default");
      if (s.comment !== undefined) bits.push("comment");
      return `Change ${op.table}.${op.column}: ${bits.join(", ")}`;
    }
    case "addRelation": {
      if (op.cardinality === "N-N")
        return `Link ${op.from.table} ↔ ${op.to.table} (many-to-many${op.through ? ` via ${op.through}` : ""})`;
      const cols = op.from.columns ? `.${op.from.columns.join(",")}` : "";
      return `Add relation ${op.from.table}${cols} → ${op.to.table}${op.cardinality === "1-1" ? " (one-to-one)" : ""}`;
    }
    case "dropRelation":
      return `Drop relation ${op.name}`;
    case "addIndex":
      return `Add ${op.unique ? "unique " : ""}index on ${op.table}(${op.columns.join(", ")})`;
    case "dropIndex":
      return `Drop index ${op.name} on ${op.table}`;
    case "addEnum":
      return `Add enum ${op.name} (${op.values.join(", ")})`;
    case "changeEnum": {
      const bits: string[] = [];
      if (op.renameTo) bits.push(`rename → ${op.renameTo}`);
      if (op.addValues?.length) bits.push(`add ${op.addValues.join(", ")}`);
      if (op.removeValues?.length) bits.push(`remove ${op.removeValues.join(", ")}`);
      if (op.renameValues?.length) bits.push(`rename ${plural(op.renameValues.length, "value")}`);
      return `Change enum ${op.enum}: ${bits.join("; ") || "no changes"}`;
    }
    case "dropEnum":
      return `Drop enum ${op.enum}`;
  }
}

/** Coarse category used for colouring op lists. */
export function opTone(op: Op): "add" | "remove" | "change" {
  if (op.op.startsWith("add")) return "add";
  if (op.op.startsWith("drop")) return "remove";
  return "change";
}
