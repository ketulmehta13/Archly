import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { applyOps } from "@/core/ops/apply";
import { getProvider } from "@/server/ai";
import { draftWithRetry } from "@/server/ai/draft";
import { baseSchema, scoreCase, summarize, toMarkdown, type CaseResult, type EvalCase } from "./score";

/**
 * Runs every case in cases.json through the real drafting pipeline
 * (prompt → provider → validation → retries), applies the ops and scores the
 * resulting schema. The provider comes from the environment exactly as in
 * the app (MOCK_AI=1, or ANTHROPIC_API_KEY / GEMINI_API_KEY + AI_PROVIDER).
 *
 *   npm run eval                       # mock unless a key is set
 *   EVAL_FILTER=blog npm run eval      # only cases whose id contains "blog"
 *   EVAL_MIN_ACCURACY=80 npm run eval  # fail below 80% accuracy (CI gate)
 */

const dir = fileURLToPath(new URL(".", import.meta.url));
const cases = JSON.parse(readFileSync(`${dir}cases.json`, "utf8")) as EvalCase[];

async function runCase(provider: ReturnType<typeof getProvider>, c: EvalCase): Promise<CaseResult> {
  const before = baseSchema(c.base);
  const started = Date.now();
  const base = { id: c.id, prompt: c.prompt, ms: 0, inputTokens: 0, outputTokens: 0 };
  try {
    const r = await draftWithRetry({ provider, schema: before, request: c.prompt, focus: c.focus });
    const ms = Date.now() - started;
    const tokens = { inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens };
    if (!r.ok)
      return {
        ...base,
        ...tokens,
        ms,
        valid: false,
        firstTry: false,
        attempts: r.attempts.length,
        checks: scoreCase(c.expect, before, null, []),
        pass: false,
        error: r.errors[0]?.message,
      };
    const applied = applyOps(before, r.ops);
    const after = applied.ok ? applied.schema : null;
    const checks = scoreCase(c.expect, before, after, r.ops);
    // A valid draft that changes nothing is not a pass, even with no expectations failing.
    const changed = r.ops.length > 0;
    return {
      ...base,
      ...tokens,
      ms,
      valid: applied.ok && changed,
      firstTry: applied.ok && changed && r.attempts.length === 1,
      attempts: r.attempts.length,
      checks,
      pass: applied.ok && changed && checks.every((x) => x.pass),
      ...(changed ? {} : { error: "No changes proposed" }),
    };
  } catch (e) {
    return {
      ...base,
      ms: Date.now() - started,
      valid: false,
      firstTry: false,
      attempts: 0,
      checks: scoreCase(c.expect, before, null, []),
      pass: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

it(
  "AI drafting eval",
  async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined); // per-request usage lines
    const provider = getProvider(process.env);
    const filter = process.env.EVAL_FILTER;
    const selected = filter ? cases.filter((c) => c.id.includes(filter)) : cases;
    const concurrency = Number(process.env.EVAL_CONCURRENCY ?? (provider.name === "mock" ? 8 : 3));

    const results: CaseResult[] = new Array(selected.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.max(1, concurrency) }, async () => {
        while (next < selected.length) {
          const i = next++;
          results[i] = await runCase(provider, selected[i]!);
        }
      }),
    );

    const summary = summarize(provider.name, provider.model, results);
    const out = `${dir}results`;
    mkdirSync(out, { recursive: true });
    writeFileSync(`${out}/${provider.name}.json`, JSON.stringify({ summary, results }, null, 2) + "\n");
    writeFileSync(`${out}/${provider.name}.md`, toMarkdown(summary, results));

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
        `provider ${summary.provider} (${summary.model}) · ${summary.cases} cases`,
        `op validity ${summary.validity}% (first attempt ${summary.firstTryValidity}%) · accuracy ${summary.accuracy}% · expectations ${summary.checkAccuracy}%`,
        `avg ${summary.avgAttempts} attempts, ${summary.avgMs} ms · tokens ${summary.inputTokens} in / ${summary.outputTokens} out`,
        `report: evals/results/${provider.name}.md`,
        "",
      ].join("\n"),
    );

    const min = Number(process.env.EVAL_MIN_ACCURACY ?? 0);
    expect(summary.accuracy).toBeGreaterThanOrEqual(min);
  },
  30 * 60_000,
);
