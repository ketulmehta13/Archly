import type { Op } from "@/core/ops/types";
import type { Schema, Table } from "@/core/schema/types";
import { emptySchema } from "@/core/schema/types";
import { buildTemplate, findTemplate } from "@/core/templates";
import { starterSchema } from "@/lib/starter";

/**
 * Scoring for the AI drafting eval. Expectations describe the *resulting
 * schema* (plus a few op kinds), not an exact op sequence, so any correct way
 * to reach the goal scores. Names are matched case-insensitively and `a|b`
 * accepts alternatives (e.g. `users.phone|phone_number`).
 */

export interface Expectations {
  /** Tables that must exist afterwards. */
  tables?: string[];
  absentTables?: string[];
  /** `table.column[|alt][:kind[|kind]]`, e.g. `posts.view_count:int|bigint`. */
  columns?: string[];
  absentColumns?: string[];
  /** `child.column[|alt]->parent` or `child.*->parent`. */
  relations?: string[];
  /** `a+b`: a junction table references both a and b (N-N). */
  junctions?: string[];
  /** `table(col1,col2)`; prefix `!` for unique. Single unique columns count. */
  indexes?: string[];
  /** `enum:value`, or `*:value` for any enum. */
  enumValues?: string[];
  /** Tables that must be byte-for-byte unchanged (scope discipline). */
  unchanged?: string[];
  /** Op kinds that must appear in the draft. */
  ops?: Op["op"][];
}

export interface EvalCase {
  id: string;
  /** `starter`, `empty` or a template id. */
  base: string;
  prompt: string;
  /** Restrict the draft to this table (the "Only <table>" chat scope). */
  focus?: string;
  expect: Expectations;
}

export interface Check {
  label: string;
  pass: boolean;
}

export function baseSchema(base: string): Schema {
  if (base === "starter") return starterSchema();
  if (base === "empty") return emptySchema("postgres");
  if (!findTemplate(base)) throw new Error(`Unknown eval base "${base}"`);
  return buildTemplate(base, "postgres");
}

const alts = (s: string) => s.toLowerCase().split("|");
const same = (a: string, pattern: string) => pattern === "*" || alts(pattern).includes(a.toLowerCase());
const table = (s: Schema, name: string) => s.tables.find((t) => same(t.name, name));
const colName = (t: Table, id: string) => t.columns.find((c) => c.id === id)?.name ?? "";

function splitColumn(spec: string): { t: string; c: string; kind?: string } {
  const [path = "", kind] = spec.split(":");
  const dot = path.indexOf(".");
  return { t: path.slice(0, dot), c: path.slice(dot + 1), kind };
}

function hasColumn(s: Schema, spec: string): boolean {
  const { t, c, kind } = splitColumn(spec);
  const col = table(s, t)?.columns.find((x) => same(x.name, c));
  return !!col && (!kind || alts(kind).includes(col.type.kind.toLowerCase()));
}

function hasRelation(s: Schema, spec: string): boolean {
  const [from = "", parent = ""] = spec.split("->");
  const { t, c } = splitColumn(from);
  const child = table(s, t);
  const target = table(s, parent);
  if (!child || !target) return false;
  return s.relations.some(
    (r) =>
      r.from.tableId === child.id &&
      r.to.tableId === target.id &&
      (c === "*" || r.from.columnIds.some((id) => same(colName(child, id), c))),
  );
}

function hasJunction(s: Schema, spec: string): boolean {
  const [a = "", b = ""] = spec.split("+");
  const ta = table(s, a);
  const tb = table(s, b);
  if (!ta || !tb) return false;
  return s.tables.some(
    (j) =>
      j.id !== ta.id &&
      j.id !== tb.id &&
      s.relations.some((r) => r.from.tableId === j.id && r.to.tableId === ta.id) &&
      s.relations.some((r) => r.from.tableId === j.id && r.to.tableId === tb.id),
  );
}

function hasIndex(s: Schema, raw: string): boolean {
  const unique = raw.startsWith("!");
  const m = raw.replace(/^!/, "").match(/^([^(]+)\(([^)]+)\)$/);
  if (!m) return false;
  const t = table(s, m[1]!);
  if (!t) return false;
  const cols = m[2]!.split(",").map((c) => c.trim());
  const matches = (ids: string[]) => ids.length === cols.length && ids.every((id, i) => same(colName(t, id), cols[i]!));
  if (t.indexes.some((i) => matches(i.columns) && (!unique || i.unique))) return true;
  if (unique && matches(t.primaryKey)) return true;
  // A unique column is implicitly indexed.
  return cols.length === 1 && !!t.columns.find((c) => same(c.name, cols[0]!))?.unique;
}

function hasEnumValue(s: Schema, spec: string): boolean {
  const [name = "", value = ""] = spec.split(":");
  return s.enums.some((e) => same(e.name, name) && e.values.some((v) => v.toLowerCase() === value.toLowerCase()));
}

/** Scores one draft. `after` is null when the draft was invalid (every check then fails). */
export function scoreCase(expect: Expectations, before: Schema, after: Schema | null, ops: Op[]): Check[] {
  const checks: Check[] = [];
  const add = (label: string, pass: (s: Schema) => boolean) => checks.push({ label, pass: !!after && pass(after) });
  for (const t of expect.tables ?? []) add(`table ${t}`, (s) => !!table(s, t));
  for (const t of expect.absentTables ?? []) add(`no table ${t}`, (s) => !table(s, t));
  for (const c of expect.columns ?? []) add(`column ${c}`, (s) => hasColumn(s, c));
  for (const c of expect.absentColumns ?? []) add(`no column ${c}`, (s) => !hasColumn(s, c));
  for (const r of expect.relations ?? []) add(`relation ${r}`, (s) => hasRelation(s, r));
  for (const j of expect.junctions ?? []) add(`junction ${j}`, (s) => hasJunction(s, j));
  for (const i of expect.indexes ?? []) add(`index ${i}`, (s) => hasIndex(s, i));
  for (const e of expect.enumValues ?? []) add(`enum value ${e}`, (s) => hasEnumValue(s, e));
  for (const t of expect.unchanged ?? [])
    add(`unchanged ${t}`, (s) => JSON.stringify(table(s, t)) === JSON.stringify(table(before, t)));
  for (const op of expect.ops ?? []) add(`op ${op}`, () => ops.some((o) => o.op === op));
  return checks;
}

export interface CaseResult {
  id: string;
  prompt: string;
  valid: boolean;
  firstTry: boolean;
  attempts: number;
  checks: Check[];
  pass: boolean;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  error?: string;
}

export interface Summary {
  provider: string;
  model: string;
  cases: number;
  validity: number;
  firstTryValidity: number;
  accuracy: number;
  checkAccuracy: number;
  avgAttempts: number;
  avgMs: number;
  inputTokens: number;
  outputTokens: number;
}

export function summarize(provider: string, model: string, results: CaseResult[]): Summary {
  const n = results.length || 1;
  const checks = results.flatMap((r) => r.checks);
  const pct = (x: number, d: number) => Math.round((x / (d || 1)) * 1000) / 10;
  return {
    provider,
    model,
    cases: results.length,
    validity: pct(results.filter((r) => r.valid).length, n),
    firstTryValidity: pct(results.filter((r) => r.firstTry).length, n),
    accuracy: pct(results.filter((r) => r.pass).length, n),
    checkAccuracy: pct(checks.filter((c) => c.pass).length, checks.length),
    avgAttempts: Math.round((results.reduce((a, r) => a + r.attempts, 0) / n) * 100) / 100,
    avgMs: Math.round(results.reduce((a, r) => a + r.ms, 0) / n),
    inputTokens: results.reduce((a, r) => a + r.inputTokens, 0),
    outputTokens: results.reduce((a, r) => a + r.outputTokens, 0),
  };
}

export function toMarkdown(summary: Summary, results: CaseResult[]): string {
  const lines = [
    `# DraftDB eval: ${summary.provider} (${summary.model})`,
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Cases | ${summary.cases} |`,
    `| Op validity (after retries) | ${summary.validity}% |`,
    `| Op validity (first attempt) | ${summary.firstTryValidity}% |`,
    `| Accuracy (all expectations met) | ${summary.accuracy}% |`,
    `| Expectation accuracy | ${summary.checkAccuracy}% |`,
    `| Avg attempts | ${summary.avgAttempts} |`,
    `| Avg latency | ${summary.avgMs} ms |`,
    `| Tokens (in / out) | ${summary.inputTokens} / ${summary.outputTokens} |`,
    "",
    "| Case | Valid | Pass | Failed checks |",
    "| --- | --- | --- | --- |",
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.valid ? "yes" : "no"} | ${r.pass ? "yes" : "no"} | ${
          r.error
            ? r.error.replace(/\|/g, "/").slice(0, 80)
            : r.checks
                .filter((c) => !c.pass)
                .map((c) => c.label)
                .join(", ")
        } |`,
    ),
  ];
  return lines.join("\n") + "\n";
}
