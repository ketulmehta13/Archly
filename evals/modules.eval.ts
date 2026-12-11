import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { applySpecOps, describeSpecOp } from "@/core/ops/spec";
import { AiProviderError, getProvider } from "@/server/ai";
import { draftModule } from "@/server/ai/module-draft";
import { AGENT_MODULES, baseSpec, scoreModuleCase } from "./modules";
import type { AgentModule, Check, ModuleCase } from "./modules";

/**
 * The module-agent eval: every case goes through the real drafting loop of
 * its module (prompt → provider → scope check → validation → retries), the
 * ops are applied and the resulting spec is scored.
 *
 *   npm run eval:modules                                   # provider from the env, as in the app
 *   EVAL_PROVIDERS=mock,anthropic npm run eval:modules     # each provider in turn
 *   EVAL_FILTER=be-,ds-primary npm run eval:modules        # only ids containing one of these
 *   EVAL_MIN_ACCURACY=80 npm run eval:modules              # fail below 80% accuracy
 *
 * Results: evals/results/modules.<provider>.{json,md}.
 */

type ProviderName = "mock" | "anthropic" | "gemini";
type Env = Record<string, string | undefined>;

interface CaseResult {
  id: string;
  module: AgentModule;
  prompt: string;
  valid: boolean;
  pass: boolean;
  attempts: number;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  checks: Check[];
  ops?: string[];
  reply?: string;
  error?: string;
}

interface ModuleSummary {
  module: AgentModule;
  cases: number;
  passed: number;
  accuracy: number;
  validity: number;
  checkAccuracy: number;
}

const dir = fileURLToPath(new URL(".", import.meta.url));
const out = `${dir}results`;
const cases = JSON.parse(readFileSync(`${dir}modules.json`, "utf8")) as ModuleCase[];
const KEY: Record<ProviderName, string | null> = { mock: null, anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY" };
const CONCURRENCY: Record<ProviderName, number> = { mock: 8, anthropic: 3, gemini: 2 };
const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);
const BACKOFF_MS = [20_000, 40_000, 60_000];
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  for (const n of names) if (!(n in KEY)) throw new Error(`Unknown provider "${n}" (use mock, anthropic, gemini).`);
  return [...new Set(names)] as ProviderName[];
}

async function runCase(provider: ReturnType<typeof getProvider>, c: ModuleCase): Promise<CaseResult> {
  const before = baseSpec(c);
  const started = Date.now();
  const r = await draftModule({ provider, module: c.module, spec: before, request: c.prompt });
  const base = {
    id: c.id,
    module: c.module,
    prompt: c.prompt,
    attempts: r.attempts.length,
    ms: Date.now() - started,
    inputTokens: r.usage.inputTokens,
    outputTokens: r.usage.outputTokens,
    reply: r.reply?.slice(0, 300),
  };
  if (!r.ok) {
    const checks = scoreModuleCase(c.expect, null, []);
    return { ...base, valid: false, pass: false, checks, error: r.errors[0]?.message ?? "Invalid draft" };
  }
  const applied = applySpecOps(before, r.ops);
  const after = applied.ok ? applied.spec : null;
  const checks = scoreModuleCase(c.expect, after, r.ops);
  // A draft must change something, unless the case expects no ops (questions, other modules' requests).
  const changedAsExpected = c.expect.noOps ? true : r.ops.length > 0;
  return {
    ...base,
    ops: r.ops.map(describeSpecOp),
    valid: applied.ok && changedAsExpected,
    pass: applied.ok && changedAsExpected && checks.every((x) => x.pass),
    checks,
    ...(changedAsExpected ? {} : { error: "No changes proposed" }),
  };
}

function summarize(results: CaseResult[]): ModuleSummary[] {
  return AGENT_MODULES.map((module) => {
    const rows = results.filter((r) => r.module === module);
    const checks = rows.flatMap((r) => r.checks);
    return {
      module,
      cases: rows.length,
      passed: rows.filter((r) => r.pass).length,
      accuracy: pct(rows.filter((r) => r.pass).length, rows.length),
      validity: pct(rows.filter((r) => r.valid).length, rows.length),
      checkAccuracy: pct(checks.filter((c) => c.pass).length, checks.length),
    };
  });
}

function toMarkdown(provider: string, model: string, modules: ModuleSummary[], results: CaseResult[]): string {
  const total = results.length;
  const passed = results.filter((r) => r.pass).length;
  const lines = [
    `# Module agents eval: ${provider} (${model})`,
    "",
    `${new Date().toISOString().slice(0, 10)} · ${total} cases · accuracy ${pct(passed, total)}%`,
    "",
    "| Module | Cases | Passed | Accuracy | Valid drafts | Expectations met |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...modules.map((m) => `| ${m.module} | ${m.cases} | ${m.passed} | ${m.accuracy}% | ${m.validity}% | ${m.checkAccuracy}% |`),
    "",
    "| Case | Result | Attempts | Missed |",
    "| --- | --- | ---: | --- |",
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.pass ? "pass" : r.valid ? "miss" : "fail"} | ${r.attempts} | ${(
          r.error ??
          r.checks
            .filter((c) => !c.pass)
            .map((c) => c.label)
            .join(", ")
        ).replace(/\|/g, "/")} |`,
    ),
    "",
  ];
  return lines.join("\n");
}

async function runProvider(name: ProviderName, multi: boolean): Promise<{ name: ProviderName; accuracy?: number; skipped?: string }> {
  const env = providerEnv(name, multi);
  const key = KEY[name];
  if (key && !env[key]?.trim()) return { name, skipped: `${key} is not set` };
  const provider = getProvider(env);
  if (provider.name !== name) return { name, skipped: `resolved to ${provider.name} instead` };

  const parts = process.env.EVAL_FILTER?.split(",").map((f) => f.trim()).filter(Boolean) ?? [];
  const selected = parts.length ? cases.filter((c) => parts.some((f) => c.id.includes(f))) : cases;
  const results: CaseResult[] = new Array(selected.length);
  let next = 0;
  let authError: string | undefined;
  const attempt = async (c: ModuleCase): Promise<CaseResult> => {
    for (let i = 0; ; i++) {
      if (authError) throw new Error(authError);
      try {
        return await runCase(provider, c);
      } catch (e) {
        const status = e instanceof AiProviderError ? e.status : undefined;
        const message = e instanceof Error ? e.message : String(e);
        if (status === 401 || status === 403) authError = message;
        else if (status && RETRYABLE.has(status) && i < BACKOFF_MS.length) {
          await sleep(BACKOFF_MS[i]!);
          continue;
        }
        return {
          id: c.id,
          module: c.module,
          prompt: c.prompt,
          valid: false,
          pass: false,
          attempts: 0,
          ms: 0,
          inputTokens: 0,
          outputTokens: 0,
          checks: scoreModuleCase(c.expect, null, []),
          error: message,
        };
      }
    }
  };
  const workers = Math.max(1, Number(process.env.EVAL_CONCURRENCY ?? CONCURRENCY[name]));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < selected.length) {
        const i = next++;
        results[i] = await attempt(selected[i]!).catch((e: unknown) => {
          authError ??= e instanceof Error ? e.message : String(e);
          return null as unknown as CaseResult;
        });
      }
    }),
  );
  if (authError) return { name, skipped: `the API rejected the key (${authError.slice(0, 160)})` };

  const modules = summarize(results);
  const passed = results.filter((r) => r.pass).length;
  if (!parts.length) {
    const file = `${out}/modules.${provider.name}`;
    writeFileSync(`${file}.json`, JSON.stringify({ provider: provider.name, model: provider.model, modules, results }, null, 2) + "\n");
    writeFileSync(`${file}.md`, toMarkdown(provider.name, provider.model, modules, results));
  }
  process.stdout.write(
    [
      "",
      ...results.map(
        (r) =>
          `${r.pass ? "PASS" : r.valid ? "MISS" : "FAIL"}  ${r.id.padEnd(28)} ${
            r.error ??
            r.checks
              .filter((c) => !c.pass)
              .map((c) => c.label)
              .join(", ")
          }`,
      ),
      "",
      ...modules.map((m) => `${m.module.padEnd(13)} ${m.passed}/${m.cases} (${m.accuracy}%) · valid ${m.validity}% · expectations ${m.checkAccuracy}%`),
      `provider ${provider.name} (${provider.model}) · ${results.length} cases · accuracy ${pct(passed, results.length)}%`,
      parts.length ? "(filtered run: results not written)" : `report: evals/results/modules.${provider.name}.md`,
      "",
    ].join("\n"),
  );
  return { name, accuracy: pct(passed, results.length) };
}

it(
  "Module agents eval",
  async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    mkdirSync(out, { recursive: true });
    const providers = requestedProviders();
    const runs = [];
    for (const p of providers) {
      const run = await runProvider(p, providers.length > 1);
      if (run.skipped) process.stdout.write(`\nskipped ${p}: ${run.skipped}\n`);
      runs.push(run);
    }
    expect(runs.filter((r) => r.skipped).map((r) => `${r.name}: ${r.skipped}`)).toEqual([]);
    const min = Number(process.env.EVAL_MIN_ACCURACY ?? 0);
    for (const r of runs) expect(r.accuracy!, r.name).toBeGreaterThanOrEqual(min);
  },
  60 * 60_000,
);
