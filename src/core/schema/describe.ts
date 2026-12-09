import { relationCardinality } from "./cardinality";
import { describeType } from "./dialects";
import type { Column, DefaultValue, Schema, Table } from "./types";

/**
 * Compact, name-based plain-text rendering of a schema. This is what the LLM
 * sees (ops are name-based too, so ids are never shown) and what "ask the
 * schema" answers from. Kept deterministic so prompts are cache-friendly.
 */

export function describeDefault(d: DefaultValue): string {
  switch (d.kind) {
    case "literal":
      return typeof d.value === "string" ? `'${d.value}'` : String(d.value);
    case "now":
      return "now()";
    case "uuid":
      return "uuid()";
    case "autoincrement":
      return "autoincrement";
  }
}

function describeColumn(schema: Schema, table: Table, c: Column): string {
  const parts = [c.name, describeType(c.type, schema.enums)];
  if (table.primaryKey.includes(c.id)) parts.push("pk");
  parts.push(c.nullable ? "null" : "not null");
  if (c.unique) parts.push("unique");
  if (c.default) parts.push(`default ${describeDefault(c.default)}`);
  if (c.comment) parts.push(`-- ${c.comment}`);
  return parts.join(" ");
}

const colNames = (t: Table | undefined, ids: string[]) =>
  ids.map((id) => t?.columns.find((c) => c.id === id)?.name ?? "?").join(", ");

export function schemaToText(schema: Schema): string {
  const lines: string[] = [`dialect: ${schema.dialect}`];
  if (schema.tables.length === 0 && schema.enums.length === 0) {
    lines.push("(empty schema: no tables yet)");
    return lines.join("\n");
  }

  for (const e of schema.enums) lines.push(`enum ${e.name}: ${e.values.join(" | ")}`);

  for (const t of schema.tables) {
    lines.push("");
    lines.push(`table ${t.name}${t.comment ? ` -- ${t.comment}` : ""}`);
    if (t.primaryKey.length > 1) lines.push(`  primary key (${colNames(t, t.primaryKey)})`);
    for (const c of t.columns) lines.push(`  ${describeColumn(schema, t, c)}`);
    for (const i of t.indexes)
      lines.push(`  ${i.unique ? "unique index" : "index"} ${i.name} (${colNames(t, i.columns)})`);
  }

  if (schema.relations.length) {
    lines.push("");
    lines.push("relations:");
    for (const r of schema.relations) {
      const from = schema.tables.find((t) => t.id === r.from.tableId);
      const to = schema.tables.find((t) => t.id === r.to.tableId);
      lines.push(
        `  ${r.name}: ${from?.name}(${colNames(from, r.from.columnIds)}) -> ${to?.name}(${colNames(to, r.to.columnIds)}) ` +
          `[${relationCardinality(schema, r)}] on delete ${r.onDelete}`,
      );
    }
  }
  return lines.join("\n");
}
