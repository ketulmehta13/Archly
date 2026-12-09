import { closestName, sameName } from "@/core/schema/naming";
import type { Schema, Table } from "@/core/schema/types";

/**
 * Static checks for SQL answers from "Ask the schema". The query is never
 * executed; we only make sure it is a single read-only statement and that the
 * tables and qualified columns it names exist in the schema. Problems are
 * phrased for the model, which gets them back on retry.
 */

const KEYWORDS = new Set(
  "select from where join inner left right full outer cross on and or not as group by order having limit offset union all distinct case when then else end is null in exists like ilike between asc desc with lateral using natural window fetch for".split(
    " ",
  ),
);

/** Replaces string literals and comments with spaces so they can't confuse the scan. */
export function stripSql(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");
}

const unquote = (id: string) => id.replace(/^["`[]|["`\]]$/g, "");
const IDENT = String.raw`(?:"[^"]+"|\x60[^\x60]+\x60|[A-Za-z_][A-Za-z0-9_$]*)`;

export function checkQuery(schema: Schema, sql: string): string[] {
  const problems: string[] = [];
  const body = stripSql(sql)
    // EXTRACT(year FROM x) and friends use FROM without naming a table.
    .replace(/\b(?:extract|substring|trim|position|overlay)\s*\([^()]*\)/gi, "0")
    .trim()
    .replace(/;\s*$/, "");
  if (!body) return ["The SQL is empty."];
  if (body.includes(";")) problems.push("Return exactly one SQL statement.");
  if (!/^(?:\(\s*)*(?:select|with)\b/i.test(body))
    problems.push("Only read-only queries (SELECT or WITH … SELECT) are allowed.");
  if (/\b(?:insert|update|delete|merge|drop|alter|create|truncate|grant|revoke)\b/i.test(body))
    problems.push("The query must not modify data or schema (no INSERT, UPDATE, DELETE, DDL or GRANT).");

  // CTE names are valid table references inside the query.
  const ctes = new Set<string>();
  for (const m of body.matchAll(
    new RegExp(String.raw`(?:\bwith\b(?:\s+recursive)?|,)\s*(${IDENT})\s*(?:\([^)]*\))?\s+as\s*\(`, "gi"),
  ))
    ctes.add(unquote(m[1]!).toLowerCase());

  // FROM/JOIN targets, with their aliases.
  const aliases = new Map<string, Table>();
  const tableNames = schema.tables.map((t) => t.name);
  const ref = new RegExp(
    String.raw`\b(?:from|join)\s+(?:(${IDENT})\s*\.\s*)?(${IDENT})(?:\s+(?:as\s+)?(${IDENT}))?`,
    "gi",
  );
  for (const m of body.matchAll(ref)) {
    const name = unquote(m[2]!);
    if (ctes.has(name.toLowerCase()) || KEYWORDS.has(name.toLowerCase())) continue;
    const table = schema.tables.find((t) => sameName(t.name, name));
    if (!table) {
      const hint = closestName(name, tableNames);
      problems.push(`Table '${name}' does not exist.${hint ? ` Did you mean '${hint}'?` : ""}`);
      continue;
    }
    aliases.set(table.name.toLowerCase(), table);
    const alias = m[3] && unquote(m[3]);
    if (alias && !KEYWORDS.has(alias.toLowerCase())) aliases.set(alias.toLowerCase(), table);
  }

  // Qualified column references (alias.column) must exist on that table.
  const seen = new Set<string>();
  for (const m of body.matchAll(new RegExp(String.raw`(${IDENT})\s*\.\s*(${IDENT}|\*)`, "g"))) {
    const table = aliases.get(unquote(m[1]!).toLowerCase());
    const column = unquote(m[2]!);
    if (!table || column === "*") continue;
    if (table.columns.some((c) => sameName(c.name, column))) continue;
    const key = `${table.name}.${column}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const hint = closestName(
      column,
      table.columns.map((c) => c.name),
    );
    problems.push(
      `Column '${column}' does not exist on table '${table.name}'.${hint ? ` Did you mean '${hint}'?` : ""}`,
    );
  }

  return problems;
}
