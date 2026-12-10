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
  /** `enum:value` that must no longer exist. */
  absentEnumValues?: string[];
  /** Tables that must be byte-for-byte unchanged (scope discipline). */
  unchanged?: string[];
  /** Op kinds that must appear in the draft. */
  ops?: Op["op"][];
}

/** What a case mainly exercises; used for the per-category breakdown. */
export const CATEGORIES = [
  "add-columns",
  "new-tables",
  "one-to-many",
  "many-to-many",
  "renames",
  "drops",
  "indexes",
  "enums",
  "scoped",
  "schema-wide",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface EvalCase {
  id: string;
  category: Category;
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

/** A table created by the draft (not in `before`) that references both sides. */
function hasJunction(s: Schema, spec: string, before: Schema): boolean {
  const [a = "", b = ""] = spec.split("+");
  const ta = table(s, a);
  const tb = table(s, b);
  if (!ta || !tb) return false;
  return s.tables.some(
    (j) =>
      !before.tables.some((t) => t.id === j.id) &&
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
  for (const j of expect.junctions ?? []) add(`junction ${j}`, (s) => hasJunction(s, j, before));
  for (const i of expect.indexes ?? []) add(`index ${i}`, (s) => hasIndex(s, i));
  for (const e of expect.enumValues ?? []) add(`enum value ${e}`, (s) => hasEnumValue(s, e));
  for (const e of expect.absentEnumValues ?? []) add(`no enum value ${e}`, (s) => !hasEnumValue(s, e));
  for (const t of expect.unchanged ?? [])
    add(`unchanged ${t}`, (s) => JSON.stringify(table(s, t)) === JSON.stringify(table(before, t)));
  for (const op of expect.ops ?? []) add(`op ${op}`, () => ops.some((o) => o.op === op));
  return checks;
}

export interface CaseResult {
  id: string;
  /** Optional so older result files still load. */
  category?: Category;
  prompt: string;
  valid: boolean;
  firstTry: boolean;
  attempts: number;
  checks: Check[];
  pass: boolean;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  error?: string;
  /** One line per drafted op (core/ops/describe), for reading what the model did. */
  ops?: string[];
  /** Validation problems sent back to the model on each rejected attempt. */
  retryProblems?: string[];
}

export interface CategoryStats {
  cases: number;
  passed: number;
  accuracy: number;
}

export type EvalSet = "tune" | "heldout";

export interface Summary {
  provider: string;
  model: string;
  /** ISO date (YYYY-MM-DD) of the run. */
  date?: string;
  /** `tune` (cases.json) or `heldout` (heldout.json). */
  set?: EvalSet;
  /** True when EVAL_FILTER ran only part of the set; such runs stay out of summary.md. */
  filtered?: boolean;
  cases: number;
  validity: number;
  firstTryValidity: number;
  accuracy: number;
  checkAccuracy: number;
  avgAttempts: number;
  avgMs: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  /** Estimated USD cost from evals/pricing.json; null when the model has no price. */
  cost?: number | null;
  byCategory?: Partial<Record<Category, CategoryStats>>;
}

/** USD per 1M tokens, as stored in evals/pricing.json. */
export interface ModelPrice {
  input: number;
  output: number;
  cachedInput?: number;
}

export interface Pricing {
  models: Record<string, ModelPrice>;
}

/**
 * Estimated cost of a run. Providers count cached prompt tokens differently:
 * Anthropic reports them apart from `input_tokens`, Gemini includes them in
 * the prompt count, so for Gemini they are subtracted before pricing.
 */
export function estimateCost(
  provider: string,
  model: string,
  usage: { inputTokens: number; outputTokens: number; cachedTokens?: number },
  pricing: Pricing | undefined,
): number | null {
  const price = pricing?.models[model];
  if (!price) return null;
  const cached = usage.cachedTokens ?? 0;
  const uncached = provider === "gemini" ? Math.max(0, usage.inputTokens - cached) : usage.inputTokens;
  const usd =
    (uncached * price.input + cached * (price.cachedInput ?? price.input) + usage.outputTokens * price.output) /
    1_000_000;
  return Math.round(usd * 10_000) / 10_000;
}

const pct = (x: number, d: number) => Math.round((x / (d || 1)) * 1000) / 10;

export interface SummarizeOptions {
  date?: string;
  set?: EvalSet;
  filtered?: boolean;
  pricing?: Pricing;
}

export function summarize(
  provider: string,
  model: string,
  results: CaseResult[],
  opts: SummarizeOptions = {},
): Summary {
  const n = results.length || 1;
  const checks = results.flatMap((r) => r.checks);
  const sum = (f: (r: CaseResult) => number) => results.reduce((a, r) => a + f(r), 0);
  const usage = {
    inputTokens: sum((r) => r.inputTokens),
    outputTokens: sum((r) => r.outputTokens),
    cachedTokens: sum((r) => r.cachedTokens ?? 0),
  };
  const byCategory: Partial<Record<Category, CategoryStats>> = {};
  for (const r of results) {
    if (!r.category) continue;
    const s = (byCategory[r.category] ??= { cases: 0, passed: 0, accuracy: 0 });
    s.cases++;
    if (r.pass) s.passed++;
  }
  for (const s of Object.values(byCategory)) s.accuracy = pct(s.passed, s.cases);
  return {
    provider,
    model,
    ...(opts.date ? { date: opts.date } : {}),
    ...(opts.set ? { set: opts.set } : {}),
    ...(opts.filtered ? { filtered: true } : {}),
    cases: results.length,
    validity: pct(results.filter((r) => r.valid).length, n),
    firstTryValidity: pct(results.filter((r) => r.firstTry).length, n),
    accuracy: pct(results.filter((r) => r.pass).length, n),
    checkAccuracy: pct(checks.filter((c) => c.pass).length, checks.length),
    avgAttempts: Math.round((sum((r) => r.attempts) / n) * 100) / 100,
    avgMs: Math.round(sum((r) => r.ms) / n),
    ...usage,
    cost: estimateCost(provider, model, usage, opts.pricing),
    byCategory,
  };
}

export const formatCost = (cost: number | null | undefined): string =>
  cost == null ? "n/a" : cost === 0 ? "$0" : cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`;

const LABEL: Record<string, string> = { mock: "Mock", anthropic: "Claude", gemini: "Gemini" };
const label = (s: Summary) => LABEL[s.provider] ?? s.provider;

function categoryTable(summaries: Summary[]): string[] {
  const used = CATEGORIES.filter((c) => summaries.some((s) => s.byCategory?.[c]));
  return [
    `| Category | ${summaries.map(label).join(" | ")} |`,
    `| --- | ${summaries.map(() => "---").join(" | ")} |`,
    ...used.map((c) => {
      const cells = summaries.map((s) => {
        const st = s.byCategory?.[c];
        return st ? `${st.accuracy}% (${st.passed}/${st.cases})` : "-";
      });
      return `| ${c} | ${cells.join(" | ")} |`;
    }),
  ];
}

export function toMarkdown(summary: Summary, results: CaseResult[]): string {
  const lines = [
    `# DraftDB eval: ${summary.provider} (${summary.model})`,
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Date | ${summary.date ?? "n/a"} |`,
    `| Set | ${summary.set ?? "tune"}${summary.filtered ? " (filtered)" : ""} |`,
    `| Cases | ${summary.cases} |`,
    `| Op validity (after retries) | ${summary.validity}% |`,
    `| Op validity (first attempt) | ${summary.firstTryValidity}% |`,
    `| Accuracy (all expectations met) | ${summary.accuracy}% |`,
    `| Expectation accuracy | ${summary.checkAccuracy}% |`,
    `| Avg attempts | ${summary.avgAttempts} |`,
    `| Avg latency | ${summary.avgMs} ms |`,
    `| Tokens (in / out / cached) | ${summary.inputTokens} / ${summary.outputTokens} / ${summary.cachedTokens ?? 0} |`,
    `| Estimated cost | ${formatCost(summary.cost)} |`,
    "",
    ...categoryTable([summary]),
    "",
    "| Case | Category | Valid | Pass | Failed checks |",
    "| --- | --- | --- | --- | --- |",
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.category ?? ""} | ${r.valid ? "yes" : "no"} | ${r.pass ? "yes" : "no"} | ${
          r.error
            ? r.error.replace(/\|/g, "/").replace(/\s+/g, " ").slice(0, 80)
            : r.checks
                .filter((c) => !c.pass)
                .map((c) => c.label)
                .join(", ")
        } |`,
    ),
  ];
  const retried = results.filter((r) => r.retryProblems?.length);
  if (retried.length) {
    lines.push("", "## Rejected attempts", "", "Validation feedback sent back to the model before it retried.", "");
    for (const r of retried)
      lines.push(
        `- **${r.id}**`,
        ...r.retryProblems!.map((p, i) => `  ${i + 1}. ${p.replace(/\s+/g, " ").replace(/\|/g, "/")}`),
      );
  }
  return lines.join("\n") + "\n";
}

const PROVIDER_ORDER = ["mock", "anthropic", "gemini"];
const rank = (s: Summary) => {
  const i = PROVIDER_ORDER.indexOf(s.provider);
  return i < 0 ? PROVIDER_ORDER.length : i;
};

function comparisonTable(summaries: Summary[]): string[] {
  const row = (name: string, f: (s: Summary) => string | number) =>
    `| ${name} | ${summaries.map((s) => f(s)).join(" | ")} |`;
  const n = (x: number) => x.toLocaleString("en-US");
  return [
    `| Metric | ${summaries.map(label).join(" | ")} |`,
    `| --- | ${summaries.map(() => "---").join(" | ")} |`,
    row("Model", (s) => `\`${s.model}\``),
    row("Date", (s) => s.date ?? "n/a"),
    row("Cases", (s) => s.cases),
    row("Op validity, first attempt", (s) => `${s.firstTryValidity}%`),
    row("Op validity, after retries", (s) => `${s.validity}%`),
    row("Accuracy (all expectations met)", (s) => `${s.accuracy}%`),
    row("Expectation accuracy", (s) => `${s.checkAccuracy}%`),
    row("Avg attempts", (s) => s.avgAttempts),
    row("Avg latency", (s) => `${(s.avgMs / 1000).toFixed(1)} s`),
    row("Tokens in / out", (s) => `${n(s.inputTokens)} / ${n(s.outputTokens)}`),
    row("Estimated cost", (s) => formatCost(s.cost)),
  ];
}

/**
 * evals/results/summary.md: one comparison across providers for the tuning
 * set with a per-category breakdown, and the held-out set reported separately.
 * Filtered (partial) runs are left out so the numbers stay comparable.
 */
export function buildSummaryMarkdown(summaries: Summary[]): string {
  const full = summaries.filter((s) => !s.filtered).sort((a, b) => rank(a) - rank(b));
  const lines = ["# DraftDB AI eval summary", ""];
  const section = (title: string, intro: string, list: Summary[]) => {
    lines.push(`## ${title}`, "", intro, "");
    if (!list.length) lines.push("_No full runs yet._", "");
    else lines.push(...comparisonTable(list), "", "### By category", "", ...categoryTable(list), "");
  };
  section(
    "Tuning set",
    "`evals/cases.json`, used while improving the prompt. A case passes when every expectation is met.",
    full.filter((s) => (s.set ?? "tune") === "tune"),
  );
  section(
    "Held-out set",
    "`evals/heldout.json`, never used while tuning; it checks that prompt changes generalise.",
    full.filter((s) => s.set === "heldout"),
  );
  lines.push(
    "Cost is an estimate from reported token counts and the list prices in `evals/pricing.json`; free-tier usage is not billed.",
    "",
  );
  return lines.join("\n");
}
