import type { Op } from "../ops/types";
import { junctionInfo } from "../schema/cardinality";
import type { Column, Id, Schema, Table } from "../schema/types";

/**
 * Schema linter: advisory checks on top of validation (which only rejects
 * schemas that are inconsistent). Every issue explains itself, carries a
 * precise prompt for "Fix with AI", and — when the fix is mechanical and
 * safe — the exact ops to apply it.
 */

export type LintSeverity = "warning" | "info";

export type LintRule =
  | "missing-primary-key"
  | "missing-fk-index"
  | "redundant-index"
  | "missing-timestamps"
  | "nullable-required"
  | "naming-case"
  | "naming-plural"
  | "repeating-group"
  | "list-in-column";

export interface LintIssue {
  /** Stable across runs while the problem persists. */
  id: string;
  rule: LintRule;
  severity: LintSeverity;
  tableId: Id;
  columnId?: Id;
  message: string;
  detail: string;
  fix?: { label: string; ops: Op[] };
  aiPrompt: string;
}

export const LINT_RULES: Record<LintRule, { title: string; severity: LintSeverity }> = {
  "missing-primary-key": { title: "Missing primary key", severity: "warning" },
  "missing-fk-index": { title: "Foreign key without an index", severity: "warning" },
  "naming-case": { title: "Inconsistent naming", severity: "warning" },
  "repeating-group": { title: "Repeating column group", severity: "warning" },
  "redundant-index": { title: "Redundant index", severity: "info" },
  "missing-timestamps": { title: "No created_at timestamp", severity: "info" },
  "nullable-required": { title: "Should probably be required", severity: "info" },
  "naming-plural": { title: "Mixed singular and plural table names", severity: "info" },
  "list-in-column": { title: "List stored in one column", severity: "info" },
};

/** Rules whose fixes are mechanical and safe to apply together ("Fix all"). */
export const SAFE_FIX_RULES = new Set<LintRule>(["missing-fk-index", "redundant-index", "missing-timestamps"]);

type Style = "snake" | "camel";

const isSnake = (s: string) => /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(s);
const isCamel = (s: string) => /^[a-z][a-z0-9]*([A-Z][a-z0-9]*)+$/.test(s) || /^[A-Z][a-z0-9]+([A-Z][a-z0-9]*)+$/.test(s);
const styleOf = (s: string): Style | null => (isSnake(s) ? "snake" : isCamel(s) ? "camel" : null);

export const toSnake = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
export const toCamel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

const TIMESTAMP_NAMES = new Set(["created_at", "createdat", "created", "inserted_at", "insertedat", "created_on"]);
const REQUIRED_NAMES = new Set(["slug", "status", "title", "created_at", "updated_at", "createdat", "updatedat"]);
const PLURAL_EXCEPTIONS = /(ss|us|is|news|data|info|media|status|series|species)$/;

const isPlural = (name: string) => {
  const last = name.split("_").pop()!.toLowerCase();
  return last.endsWith("s") && !PLURAL_EXCEPTIONS.test(last);
};

function columnName(t: Table, id: Id) {
  return t.columns.find((c) => c.id === id)?.name ?? id;
}

/** Does an index (or the PK, or a unique column) start with exactly these columns? */
function covered(t: Table, cols: Id[]): boolean {
  const leads = (list: Id[]) => cols.every((c, i) => list[i] === c);
  if (leads(t.primaryKey)) return true;
  if (t.indexes.some((i) => leads(i.columns))) return true;
  return cols.length === 1 && t.columns.some((c) => c.id === cols[0] && c.unique);
}

export function lintSchema(schema: Schema): LintIssue[] {
  const issues: LintIssue[] = [];
  const tableById = new Map(schema.tables.map((t) => [t.id, t]));
  const junctions = new Set(schema.tables.filter((t) => junctionInfo(schema, t)).map((t) => t.id));
  const tz = schema.dialect === "postgres";

  const push = (i: Omit<LintIssue, "severity">) => issues.push({ ...i, severity: LINT_RULES[i.rule].severity });

  for (const t of schema.tables) {
    if (t.primaryKey.length === 0)
      push({
        id: `missing-primary-key:${t.id}`,
        rule: "missing-primary-key",
        tableId: t.id,
        message: `${t.name} has no primary key`,
        detail: "Without one, rows can't be reliably updated, referenced or replicated.",
        aiPrompt: `Add a primary key to the ${t.name} table (an id column if it doesn't have a natural key).`,
      });

    // Redundant indexes: one index whose columns are a prefix of another (or of the PK).
    for (const idx of t.indexes) {
      if (idx.unique) continue;
      const prefixOf = (list: Id[]) => list.length >= idx.columns.length && idx.columns.every((c, i) => list[i] === c);
      const coveredBy = prefixOf(t.primaryKey)
        ? "The primary key"
        : t.indexes.find(
            (o) => o.id !== idx.id && prefixOf(o.columns) && (o.columns.length > idx.columns.length || o.unique),
          )?.name;
      if (coveredBy)
        push({
          id: `redundant-index:${t.id}:${idx.id}`,
          rule: "redundant-index",
          tableId: t.id,
          message: `${idx.name} on ${t.name} is redundant`,
          detail: `${coveredBy === "The primary key" ? coveredBy : `Index ${coveredBy}`} already starts with the same columns, so this index only slows down writes.`,
          fix: { label: `Drop index ${idx.name}`, ops: [{ op: "dropIndex", table: t.name, name: idx.name }] },
          aiPrompt: `Drop the redundant index ${idx.name} on ${t.name}.`,
        });
    }

    if (!junctions.has(t.id) && !t.columns.some((c) => TIMESTAMP_NAMES.has(c.name.toLowerCase())))
      push({
        id: `missing-timestamps:${t.id}`,
        rule: "missing-timestamps",
        tableId: t.id,
        message: `${t.name} doesn't record when rows were created`,
        detail: "A created_at column makes debugging, auditing and incremental syncs much easier.",
        fix: {
          label: `Add ${t.name}.created_at`,
          ops: [
            {
              op: "addColumn",
              table: t.name,
              column: { name: "created_at", type: { kind: "timestamp", withTimezone: tz }, default: { kind: "now" } },
            },
          ],
        },
        aiPrompt: `Add created_at and updated_at timestamps to the ${t.name} table.`,
      });

    for (const c of t.columns) {
      if (c.nullable && !c.comment && REQUIRED_NAMES.has(c.name.toLowerCase()))
        push({
          id: `nullable-required:${t.id}:${c.id}`,
          rule: "nullable-required",
          tableId: t.id,
          columnId: c.id,
          message: `${t.name}.${c.name} is nullable`,
          detail: `Columns named ${c.name} are almost always required. Making it NOT NULL needs existing NULL rows to be backfilled first.`,
          fix: {
            label: `Make ${t.name}.${c.name} required`,
            ops: [{ op: "changeColumn", table: t.name, column: c.name, set: { nullable: false } }],
          },
          aiPrompt: `Make ${t.name}.${c.name} NOT NULL${c.name.includes("_at") ? " with a default of now" : ""}.`,
        });

      if ((c.type.kind === "string" || c.type.kind === "text") && /(^|_)(ids|tags|list|emails|phones)$/.test(c.name))
        push({
          id: `list-in-column:${t.id}:${c.id}`,
          rule: "list-in-column",
          tableId: t.id,
          columnId: c.id,
          message: `${t.name}.${c.name} looks like a list stored as text`,
          detail:
            "Comma-separated values can't be indexed, joined or kept consistent. A child or junction table is the normalized shape.",
          aiPrompt: `Replace ${t.name}.${c.name} with a separate table (or a many-to-many junction) so each value is its own row.`,
        });
    }

    // Repeating groups: phone1, phone2 / email_1, email_2 (but not address_line1/2).
    const groups = new Map<string, Column[]>();
    for (const c of t.columns) {
      const m = /^(.*?[a-z])_?(\d+)$/.exec(c.name);
      if (!m || /line$/.test(m[1]!)) continue;
      const list = groups.get(m[1]!) ?? [];
      list.push(c);
      groups.set(m[1]!, list);
    }
    for (const [base, cols] of groups)
      if (cols.length >= 2)
        push({
          id: `repeating-group:${t.id}:${base}`,
          rule: "repeating-group",
          tableId: t.id,
          columnId: cols[0]!.id,
          message: `${t.name} repeats ${base} as ${cols.map((c) => c.name).join(", ")}`,
          detail: "Numbered columns cap how many values a row can have and make queries awkward (first normal form).",
          aiPrompt: `Normalize ${t.name}: move ${cols.map((c) => c.name).join(", ")} into a separate ${t.name}_${base}s table with one row per value, linked to ${t.name}.`,
        });
  }

  // Foreign keys without an index on the child columns.
  for (const r of schema.relations) {
    const child = tableById.get(r.from.tableId);
    const parent = tableById.get(r.to.tableId);
    if (!child || !parent || covered(child, r.from.columnIds)) continue;
    const cols = r.from.columnIds.map((id) => columnName(child, id));
    push({
      id: `missing-fk-index:${child.id}:${r.id}`,
      rule: "missing-fk-index",
      tableId: child.id,
      columnId: r.from.columnIds[0],
      message: `${child.name}(${cols.join(", ")}) is a foreign key without an index`,
      detail: `Joins to ${parent.name} and deletes on ${parent.name} have to scan the whole ${child.name} table.`,
      fix: { label: `Index ${child.name}(${cols.join(", ")})`, ops: [{ op: "addIndex", table: child.name, columns: cols }] },
      aiPrompt: `Add an index on ${child.name}(${cols.join(", ")}).`,
    });
  }

  // Naming: identifiers whose style disagrees with the schema's majority.
  const names: { name: string; table: Table; column?: Column }[] = [];
  for (const t of schema.tables) {
    names.push({ name: t.name, table: t });
    for (const c of t.columns) names.push({ name: c.name, table: t, column: c });
  }
  const counts = { snake: 0, camel: 0 };
  for (const n of names) {
    const s = styleOf(n.name);
    if (s) counts[s]++;
  }
  const majority: Style | null =
    counts.snake > counts.camel ? "snake" : counts.camel > counts.snake ? "camel" : null;
  if (majority) {
    const convert = majority === "snake" ? toSnake : toCamel;
    for (const n of names) {
      const s = styleOf(n.name);
      if (!s || s === majority) continue;
      const to = convert(n.name);
      const taken = n.column
        ? n.table.columns.some((c) => c.name.toLowerCase() === to.toLowerCase())
        : schema.tables.some((t) => t.name.toLowerCase() === to.toLowerCase());
      const what = n.column ? `${n.table.name}.${n.name}` : n.name;
      push({
        id: `naming-case:${n.table.id}:${n.column?.id ?? ""}`,
        rule: "naming-case",
        tableId: n.table.id,
        columnId: n.column?.id,
        message: `${what} is ${s === "camel" ? "camelCase" : "snake_case"}; most names are ${majority === "camel" ? "camelCase" : "snake_case"}`,
        detail: `Mixed styles make queries error-prone. Suggested name: ${to}.`,
        fix: taken
          ? undefined
          : {
              label: `Rename to ${to}`,
              ops: n.column
                ? [{ op: "renameColumn", table: n.table.name, column: n.name, to }]
                : [{ op: "renameTable", table: n.table.name, to }],
            },
        aiPrompt: `Rename ${what} to ${to} to match the naming convention.`,
      });
    }
  }

  // Table names: mostly plural with a few singular ones, or the reverse.
  const regular = schema.tables.filter((t) => !junctions.has(t.id));
  const plural = regular.filter((t) => isPlural(t.name));
  const singular = regular.filter((t) => !isPlural(t.name));
  const [minority, convention]: [Table[], string] =
    plural.length >= 2 && singular.length < plural.length
      ? [singular, "plural"]
      : singular.length >= 2 && plural.length < singular.length
        ? [plural, "singular"]
        : [[], ""];
  for (const t of minority)
    push({
      id: `naming-plural:${t.id}`,
      rule: "naming-plural",
      tableId: t.id,
      message: `${t.name} is ${convention === "plural" ? "singular" : "plural"}; most tables are ${convention}`,
      detail: "Pick one convention for table names so nobody has to guess.",
      aiPrompt: `Rename the ${t.name} table to its ${convention} form to match the other tables.`,
    });

  const order: Record<LintSeverity, number> = { warning: 0, info: 1 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** Combines the safe fixes of `issues` into one batch (one undo step). */
export function safeFixOps(issues: LintIssue[]): Op[] {
  return issues.filter((i) => i.fix && SAFE_FIX_RULES.has(i.rule)).flatMap((i) => i.fix!.ops);
}
