import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { applyOps } from "@/core/ops/apply";
import { describeOp } from "@/core/ops/describe";
import { AiProviderError, getProvider } from "@/server/ai";
import { draftWithRetry } from "@/server/ai/draft";
import {
  baseSchema,
  buildSummaryMarkdown,
  formatCost,
  scoreCase,
  summarize,
  toMarkdown,
  type CaseResult,
  type EvalCase,
  type EvalSet,
  type Pricing,
  type Summary,
} from "./score";

/**
 * Runs every case through the real drafting pipeline (prompt → provider →
 * validation → retries), applies the ops and scores the resulting schema.
 *
 *   npm run eval                                   # provider from the env, as in the app
 *   EVAL_PROVIDERS=mock,anthropic,gemini npm run eval   # each provider in turn
 *   EVAL_SET=heldout npm run eval                  # the held-out cases (evals/heldout.json)
 *   EVAL_FILTER=blog npm run eval                  # only ids containing "blog" (kept out of summary.md)
 *   EVAL_MIN_ACCURACY=80 npm run eval              # fail below 80% accuracy (CI gate)
 *
 * Models: EVAL_MODEL_ANTHROPIC / EVAL_MODEL_GEMINI, else AI_MODEL for a
 * single-provider run, else each provider's default. Results go to
 * evals/results/<provider>[.heldout].{json,md}; summary.md is rebuilt from
 * every result file after each run.
 */

type ProviderName = "mock" | "anthropic" | "gemini";
type Env = Record<string, string | undefined>;

const dir = fileURLToPath(new URL(".", import.meta.url));
const out = `${dir}results`;
const set: EvalSet = process.env.EVAL_SET === "heldout" ? "heldout" : "tune";
const cases = JSON.parse(readFileSync(`${dir}${set === "heldout" ? "heldout" : "cases"}.json`, "utf8")) as EvalCase[];
const pricing = JSON.parse(readFileSync(`${dir}pricing.json`, "utf8")) as Pricing;

const KEY: Record<ProviderName, string | null> = {
  mock: null,
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
};
const DEFAULT_CONCURRENCY: Record<ProviderName, number> = { mock: 8, anthropic: 3, gemini: 2 };
const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);
const BACKOFF_MS = [20_000, 40_000, 60_000];
const MAX_TRANSIENT_RETRIES = BACKOFF_MS.length;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The environment one provider runs with, so several providers never share AI_MODEL. */
function providerEnv(p: ProviderName, multi: boolean): Env {
  const env: Env = { ...process.env, MOCK_AI: p === "mock" ? "1" : undefined, AI_PROVIDER: p === "mock" ? undefined : p };
  const own = process.env[`EVAL_MODEL_${p.toUpperCase()}`]?.trim();
  env.AI_MODEL = own || (multi ? undefined : process.env.AI_MODEL);
  return env;
}

function requestedProviders(): ProviderName[] {
  const raw = process.env.EVAL_PROVIDERS?.trim();
  if (!raw) return [getProvider(process.env).name];
  const names = raw.split(",").map((s) => s.trim().toLowerCase());
  for (const n of names)
    if (!(n in KEY)) throw new Error(`Unknown provider "${n}" in EVAL_PROVIDERS (use mock, anthropic, gemini).`);
  return [...new Set(names)] as ProviderName[];
}

async function runCase(provider: ReturnType<typeof getProvider>, c: EvalCase): Promise<CaseResult> {
  const before = baseSchema(c.base);
  const started = Date.now();
  const base = { id: c.id, category: c.category, prompt: c.prompt, ms: 0, inputTokens: 0, outputTokens: 0 };
  const failed = (error: string, extra: Partial<CaseResult> = {}): CaseResult => ({
    ...base,
    ms: Date.now() - started,
    valid: false,
    firstTry: false,
    attempts: 0,
    checks: scoreCase(c.expect, before, null, []),
    pass: false,
    error,
    ...extra,
  });
  const r = await draftWithRetry({ provider, schema: before, request: c.prompt, focus: c.focus });
  const ms = Date.now() - started;
  const tokens = {
    inputTokens: r.usage.inputTokens,
    outputTokens: r.usage.outputTokens,
    cachedTokens: r.usage.cachedTokens ?? 0,
  };
  // Why each rejected attempt was rejected: the raw material for root-cause analysis.
  const retryProblems = r.attempts.filter((a) => !a.ok && a.problems).map((a) => a.problems!.slice(0, 600));
  const trace = retryProblems.length ? { retryProblems } : {};
  if (!r.ok)
    return failed(r.errors[0]?.message ?? "Invalid draft", { ...tokens, ...trace, ms, attempts: r.attempts.length });
  const applied = applyOps(before, r.ops);
  const after = applied.ok ? applied.schema : null;
  const checks = scoreCase(c.expect, before, after, r.ops);
  // A valid draft that changes nothing is not a pass, even with no expectations failing.
  const changed = r.ops.length > 0;
  return {
    ...base,
    ...tokens,
    ...trace,
    ops: r.ops.map(describeOp),
    ms,
    valid: applied.ok && changed,
    firstTry: applied.ok && changed && r.attempts.length === 1,
    attempts: r.attempts.length,
    checks,
    pass: applied.ok && changed && checks.every((x) => x.pass),
    ...(changed ? {} : { error: "No changes proposed" }),
  };
}

interface ProviderRun {
  name: ProviderName;
  summary?: Summary;
  skipped?: string;
}

async function runProvider(name: ProviderName, multi: boolean): Promise<ProviderRun> {
  const env = providerEnv(name, multi);
  const key = KEY[name];
  if (key && !env[key]?.trim()) return { name, skipped: `${key} is not set` };
  const provider = getProvider(env);
  if (provider.name !== name) return { name, skipped: `resolved to ${provider.name} instead` };

  const filter = process.env.EVAL_FILTER;
  const parts = filter?.split(",").map((f) => f.trim()).filter(Boolean) ?? [];
  const selected = parts.length ? cases.filter((c) => parts.some((f) => c.id.includes(f))) : cases;
  const concurrency = Number(process.env.EVAL_CONCURRENCY ?? DEFAULT_CONCURRENCY[name]);
  let authError: string | undefined;

  const attemptCase = async (c: EvalCase): Promise<CaseResult> => {
    for (let i = 0; ; i++) {
      if (authError) return { ...skippedResult(c), error: "skipped: provider rejected the API key" };
      try {
        return await runCase(provider, c);
      } catch (e) {
        const status = e instanceof AiProviderError ? e.status : undefined;
        const message = e instanceof Error ? e.message : String(e);
        if (status === 401 || status === 403) authError = message;
        else if (status && RETRYABLE.has(status) && i < MAX_TRANSIENT_RETRIES) {
          await sleep(BACKOFF_MS[i]!); // free tiers rate-limit per minute, so wait past the window
          continue;
        }
        return { ...skippedResult(c), error: message };
      }
    }
  };

  const results: CaseResult[] = new Array(selected.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, async () => {
      while (next < selected.length) {
        const i = next++;
        results[i] = await attemptCase(selected[i]!);
      }
    }),
  );
  if (authError) return { name, skipped: `the API rejected the key (${authError.slice(0, 160)})` };

  const summary = summarize(provider.name, provider.model, results, {
    date: new Date().toISOString().slice(0, 10),
    set,
    filtered: !!filter,
    pricing,
  });
  const file = `${out}/${provider.name}${set === "heldout" ? ".heldout" : ""}`;
  writeFileSync(`${file}.json`, JSON.stringify({ summary, results }, null, 2) + "\n");
  writeFileSync(`${file}.md`, toMarkdown(summary, results));

  const row = (r: CaseResult) =>
    `${r.pass ? "PASS" : r.valid ? "MISS" : "FAIL"}  ${r.id.padEnd(28)} ${
      r.error ??
      r.checks
        .filter((c) => !c.pass)
        .map((c) => c.label)
        .join(", ")
    }`;
  process.stdout.write(
    [
      "",
      ...results.map(row),
      "",
      `provider ${summary.provider} (${summary.model}) · ${set} set · ${summary.cases} cases`,
      `op validity ${summary.validity}% (first attempt ${summary.firstTryValidity}%) · accuracy ${summary.accuracy}% · expectations ${summary.checkAccuracy}%`,
      `avg ${summary.avgAttempts} attempts, ${summary.avgMs} ms · tokens ${summary.inputTokens} in / ${summary.outputTokens} out · est. cost ${formatCost(summary.cost)}`,
      `report: evals/results/${provider.name}${set === "heldout" ? ".heldout" : ""}.md`,
      "",
    ].join("\n"),
  );
  return { name, summary };
}

function skippedResult(c: EvalCase): CaseResult {
  return {
    id: c.id,
    category: c.category,
    prompt: c.prompt,
    valid: false,
    firstTry: false,
    attempts: 0,
    checks: scoreCase(c.expect, baseSchema(c.base), null, []),
    pass: false,
    ms: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
}

/** Rebuilds summary.md from every result file on disk (runs may happen on different days). */
function writeSummary(): void {
  const summaries: Summary[] = [];
  for (const f of readdirSync(out)) {
    if (!f.endsWith(".json")) continue;
    try {
      const s = (JSON.parse(readFileSync(`${out}/${f}`, "utf8")) as { summary?: Summary }).summary;
      if (s) summaries.push(s);
    } catch {
      // Not a result file.
    }
  }
  writeFileSync(`${out}/summary.md`, buildSummaryMarkdown(summaries));
}

it(
  "AI drafting eval",
  async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined); // per-request usage lines
    mkdirSync(out, { recursive: true });
    const providers = requestedProviders();
    const runs: ProviderRun[] = [];
    for (const p of providers) {
      const run = await runProvider(p, providers.length > 1);
      if (run.skipped) process.stdout.write(`\nskipped ${p}: ${run.skipped}\n`);
      runs.push(run);
    }
    writeSummary();
    process.stdout.write("summary: evals/results/summary.md\n\n");

    // A named provider that could not run is a failure: the numbers would silently be missing.
    expect(runs.filter((r) => r.skipped).map((r) => `${r.name}: ${r.skipped}`)).toEqual([]);
    const min = Number(process.env.EVAL_MIN_ACCURACY ?? 0);
    for (const r of runs) expect(r.summary!.accuracy, r.name).toBeGreaterThanOrEqual(min);
  },
  60 * 60_000,
);
