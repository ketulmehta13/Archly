import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyOps } from "@/core/ops/apply";
import type { Op } from "@/core/ops/types";
import {
  baseSchema,
  buildSummaryMarkdown,
  CATEGORIES,
  estimateCost,
  scoreCase,
  summarize,
  type CaseResult,
  type EvalCase,
  type Pricing,
} from "../../../evals/score";

const load = (f: string) =>
  JSON.parse(readFileSync(new URL(`../../../evals/${f}`, import.meta.url), "utf8")) as EvalCase[];
const tuning = load("cases.json");
const heldout = load("heldout.json");
const cases = [...tuning, ...heldout];

describe("eval dataset", () => {
  it("has 30+ tuning and 10 held-out cases, uniquely named, with buildable bases", () => {
    expect(tuning.length).toBeGreaterThanOrEqual(30);
    expect(heldout.length).toBe(10);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const c of cases) {
      const schema = baseSchema(c.base);
      if (c.focus)
        expect(
          schema.tables.map((t) => t.name),
          c.id,
        ).toContain(c.focus);
      for (const t of [...(c.expect.unchanged ?? []), ...(c.expect.absentTables ?? [])])
        expect(
          schema.tables.some((x) => t.split("|").includes(x.name)),
          `${c.id}: ${t}`,
        ).toBe(true);
    }
  });

  it("tags every case with a known category and covers every category in both sets", () => {
    for (const c of cases) expect(CATEGORIES, c.id).toContain(c.category);
    for (const set of [tuning, heldout]) expect(new Set(set.map((c) => c.category)).size).toBe(CATEGORIES.length);
  });

  it("keeps held-out prompts distinct from the tuning prompts", () => {
    const seen = new Set(tuning.map((c) => c.prompt.toLowerCase()));
    for (const c of heldout) expect(seen.has(c.prompt.toLowerCase()), c.id).toBe(false);
  });

  it("never expects something the base schema already satisfies", () => {
    for (const c of cases) {
      const before = baseSchema(c.base);
      // Schema checks only: "unchanged" and op-kind checks pass or fail trivially here.
      const checks = scoreCase(c.expect, before, before, []).filter(
        (x) => !x.label.startsWith("unchanged ") && !x.label.startsWith("op "),
      );
      expect(
        checks.some((x) => !x.pass),
        c.id,
      ).toBe(true);
    }
  });
});

describe("scoreCase", () => {
  const before = baseSchema("starter");
  const run = (ops: Op[]) => {
    const r = applyOps(before, ops);
    if (!r.ok) throw new Error(r.errors[0]!.message);
    return r.schema;
  };

  it("passes a correct draft and checks scope", () => {
    const ops: Op[] = [
      {
        op: "addColumn",
        table: "users",
        column: { name: "phone_number", type: { kind: "string", length: 32 }, nullable: true },
      },
    ];
    const checks = scoreCase(
      { columns: ["users.phone|phone_number:string"], unchanged: ["products"], ops: ["addColumn"] },
      before,
      run(ops),
      ops,
    );
    expect(checks.every((c) => c.pass)).toBe(true);
  });

  it("catches wrong kinds, collateral edits and missing relations", () => {
    const ops: Op[] = [
      { op: "addColumn", table: "products", column: { name: "phone", type: { kind: "int" }, nullable: true } },
      {
        op: "addTable",
        name: "reviews",
        columns: [{ name: "id", type: { kind: "uuid" }, nullable: false }],
        primaryKey: ["id"],
      },
    ];
    const after = run(ops);
    const failed = scoreCase(
      {
        columns: ["products.phone:string"],
        unchanged: ["products"],
        relations: ["reviews.*->products"],
        tables: ["reviews"],
      },
      before,
      after,
      ops,
    ).filter((c) => !c.pass);
    expect(failed.map((c) => c.label)).toEqual([
      "column products.phone:string",
      "relation reviews.*->products",
      "unchanged products",
    ]);
  });

  it("fails every check when the draft was invalid", () => {
    expect(scoreCase({ tables: ["users"] }, before, null, []).every((c) => !c.pass)).toBe(true);
  });

  it("recognises junction tables and unique indexes", () => {
    const blog = baseSchema("blog");
    const withoutJunction = { ...blog, tables: blog.tables.filter((t) => t.name !== "post_tags") };
    expect(
      scoreCase({ junctions: ["posts+tags"], indexes: ["!tags(slug)"] }, withoutJunction, blog, []).map(
        (c) => c.pass,
      ),
    ).toEqual([true, true]);
    // A junction that was already there is not a new N-N relation.
    expect(scoreCase({ junctions: ["posts+tags"] }, blog, blog, [])[0]!.pass).toBe(false);
  });
});

describe("summarize", () => {
  it("computes validity and accuracy percentages", () => {
    const r = (pass: boolean, valid: boolean, firstTry = valid): CaseResult => ({
      id: "x",
      prompt: "",
      valid,
      firstTry,
      attempts: firstTry ? 1 : 2,
      checks: [{ label: "a", pass }],
      pass,
      ms: 10,
      inputTokens: 100,
      outputTokens: 20,
    });
    const s = summarize("mock", "m", [r(true, true), r(false, true, false), r(false, false, false), r(true, true)]);
    expect(s).toMatchObject({
      cases: 4,
      validity: 75,
      firstTryValidity: 50,
      accuracy: 50,
      checkAccuracy: 50,
      inputTokens: 400,
    });
  });

  const result = (category: CaseResult["category"], pass: boolean): CaseResult => ({
    id: `${category}-${pass}`,
    category,
    prompt: "",
    valid: true,
    firstTry: true,
    attempts: 1,
    checks: [{ label: "a", pass }],
    pass,
    ms: 1000,
    inputTokens: 1_000_000,
    outputTokens: 100_000,
  });

  it("breaks accuracy down by category and records run metadata", () => {
    const s = summarize("anthropic", "m", [result("drops", true), result("drops", false), result("enums", true)], {
      date: "2026-12-10",
      set: "heldout",
    });
    expect(s.byCategory).toEqual({
      drops: { cases: 2, passed: 1, accuracy: 50 },
      enums: { cases: 1, passed: 1, accuracy: 100 },
    });
    expect(s).toMatchObject({ date: "2026-12-10", set: "heldout", cost: null });
    expect(s.filtered).toBeUndefined();
  });
});

describe("estimateCost", () => {
  const pricing: Pricing = { models: { m: { input: 4, output: 20, cachedInput: 0.2 }, free: { input: 0, output: 0 } } };

  it("prices tokens per million from the pricing table", () => {
    expect(estimateCost("anthropic", "m", { inputTokens: 1_000_000, outputTokens: 500_000 }, pricing)).toBe(14);
    expect(estimateCost("anthropic", "free", { inputTokens: 5, outputTokens: 5 }, pricing)).toBe(0);
  });

  it("returns null for a model without a price instead of guessing", () => {
    expect(estimateCost("gemini", "unknown", { inputTokens: 1, outputTokens: 1 }, pricing)).toBeNull();
    expect(estimateCost("gemini", "m", { inputTokens: 1, outputTokens: 1 }, undefined)).toBeNull();
  });

  it("counts cached tokens once for each provider's reporting style", () => {
    // Anthropic: cached tokens are reported in addition to input tokens.
    expect(
      estimateCost("anthropic", "m", { inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 1_000_000 }, pricing),
    ).toBe(4.2);
    // Gemini: the prompt count already includes the cached tokens.
    expect(
      estimateCost("gemini", "m", { inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 500_000 }, pricing),
    ).toBe(2.1);
  });

  it("has a price for every default model", () => {
    const file = JSON.parse(
      readFileSync(new URL("../../../evals/pricing.json", import.meta.url), "utf8"),
    ) as Pricing;
    for (const m of ["claude-opus-5-5", "gemini-3.5-flash-lite", "mock-rules-v1"]) expect(file.models[m], m).toBeDefined();
  });
});

describe("buildSummaryMarkdown", () => {
  const s = (provider: string, extra: object = {}) => ({
    ...summarize(provider, `${provider}-model`, [], { date: "2026-12-10" }),
    ...extra,
  });

  it("compares providers in a fixed order and separates the held-out set", () => {
    const md = buildSummaryMarkdown([
      s("gemini"),
      s("mock"),
      s("anthropic", { accuracy: 91.4 }),
      s("anthropic", { set: "heldout", accuracy: 80 }),
    ]);
    const [tune, held] = md.split("## Held-out set");
    expect(tune).toContain("| Metric | Mock | Claude | Gemini |");
    expect(tune).toContain("91.4%");
    expect(held).toContain("| Metric | Claude |");
    expect(held).toContain("80%");
  });

  it("leaves filtered runs out and says when a set has no runs", () => {
    const md = buildSummaryMarkdown([s("mock", { filtered: true })]);
    expect(md).not.toContain("| Metric |");
    expect(md.match(/No full runs yet/g)).toHaveLength(2);
  });
});
