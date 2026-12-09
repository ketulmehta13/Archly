import type { Schema } from "@/core/schema/types";
import type { OpError } from "./issues";
import type { Op } from "./types";

/**
 * Scope check for chat requests made with a table selected. A scoped draft may
 * change the focused table (columns, indexes, its own relations, renaming or
 * dropping it), create new tables and enums, and link anything to the focused
 * table. It may not modify, rename or drop any other existing table, or change
 * an enum that other tables use. Violations are returned as ordinary op errors
 * so the drafting loop can send them back to the model.
 */

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function scopeViolations(schema: Schema, ops: Op[], focus: string): OpError[] {
  const focusTable = schema.tables.find((t) => sameName(t.name, focus));
  if (!focusTable) return [];

  // Names (lower case) of tables this batch may touch: the focus plus anything it creates.
  const allowed = new Set([focusTable.name.toLowerCase()]);
  const ok = (name: string | undefined) => name !== undefined && allowed.has(name.toLowerCase());
  const errors: OpError[] = [];
  const outside = (opIndex: number, path: string, table: string) =>
    errors.push({
      opIndex,
      path,
      code: "OUT_OF_SCOPE",
      message: `This request is scoped to table '${focusTable.name}'. Op ${opIndex} changes '${table}', which is outside that scope. Only change '${focusTable.name}' (new tables linked to it are fine).`,
    });

  const tableName = (id: string) => schema.tables.find((t) => t.id === id)?.name ?? "";

  ops.forEach((op, i) => {
    switch (op.op) {
      case "addTable":
        allowed.add(op.name.toLowerCase());
        return;
      case "addEnum":
        return;
      case "renameTable":
        if (ok(op.table)) allowed.add(op.to.toLowerCase());
        else outside(i, "table", op.table);
        return;
      case "dropTable":
      case "addColumn":
      case "dropColumn":
      case "renameColumn":
      case "changeColumn":
      case "addIndex":
      case "dropIndex":
        if (!ok(op.table)) outside(i, "table", op.table);
        return;
      case "addRelation": {
        if (op.cardinality === "N-N") {
          // A junction links two tables without changing either one, but one end must be in scope.
          if (ok(op.from.table) || ok(op.to.table)) {
            if (op.through) allowed.add(op.through.toLowerCase());
          } else outside(i, "from.table", op.from.table);
          return;
        }
        // The FK column lives on the child ("from") table; the parent is untouched.
        if (!ok(op.from.table)) outside(i, "from.table", op.from.table);
        return;
      }
      case "dropRelation": {
        const rel = schema.relations.find((r) => sameName(r.name, op.name));
        if (!rel) return; // created in this batch, or unknown: the validator reports that
        const from = tableName(rel.from.tableId);
        const to = tableName(rel.to.tableId);
        if (!ok(from) && !sameName(to, focusTable.name)) outside(i, "name", from);
        return;
      }
      case "changeEnum":
      case "dropEnum": {
        const en = schema.enums.find((e) => sameName(e.name, op.enum));
        if (!en) return;
        const users = schema.tables.filter((t) =>
          t.columns.some((c) => c.type.kind === "enum" && c.type.enumId === en.id),
        );
        const other = users.find((t) => !ok(t.name));
        if (other) outside(i, "enum", other.name);
        return;
      }
    }
  });
  return errors;
}

/** Prompt text telling the model about the scope. */
export function scopeInstruction(focus: string): string {
  return `Scope: the user has selected the table "${focus}". Limit changes to "${focus}": you may add, change or drop its columns, indexes and relations, rename or drop it, and create new tables or enums linked to it. Do NOT modify, rename or drop any other existing table. If the request needs changes elsewhere, say so in "reply" and return only the in-scope ops.`;
}
