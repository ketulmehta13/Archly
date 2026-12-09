import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyOps } from "@/core/ops/apply";
import type { Op } from "@/core/ops/types";
import { baseSchema, scoreCase, summarize, type CaseResult, type EvalCase } from "../../../evals/score";

const cases = JSON.parse(readFileSync(new URL("../../../evals/cases.json", import.meta.url), "utf8")) as EvalCase[];

describe("eval dataset", () => {
  it("has 30+ uniquely named cases with buildable bases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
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
    expect(
      scoreCase({ junctions: ["posts+tags"], indexes: ["!tags(slug)"] }, blog, blog, []).map((c) => c.pass),
    ).toEqual([true, true]);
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
});
