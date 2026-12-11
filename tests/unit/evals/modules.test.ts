import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applySpecOps } from "@/core/ops/spec";
import { mockModuleDraft } from "@/server/ai/mock-modules";
import { AGENT_MODULES, baseSpec, hueOf, nameMatches, scoreModuleCase, type ModuleCase } from "../../../evals/modules";

const cases = JSON.parse(readFileSync(new URL("../../../evals/modules.json", import.meta.url), "utf8")) as ModuleCase[];

describe("module eval set", () => {
  it("has at least 15 cases per module agent, with unique ids", () => {
    for (const m of AGENT_MODULES) expect(cases.filter((c) => c.module === m).length, m).toBeGreaterThanOrEqual(15);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });

  it("builds every case's starting spec and every case expects something", () => {
    for (const c of cases) {
      expect(() => baseSpec(c), c.id).not.toThrow();
      expect(Object.keys(c.expect).length, c.id).toBeGreaterThan(0);
    }
  });

  it("covers questions and out-of-scope requests for each module", () => {
    for (const m of AGENT_MODULES) expect(cases.filter((c) => c.module === m && c.expect.noOps).length, m).toBeGreaterThanOrEqual(2);
  });
});

describe("module scorer", () => {
  it("matches names loosely but not wrongly", () => {
    expect(nameMatches("Checkout flow", "checkout")).toBe(true);
    expect(nameMatches("Sign in", "Login|Sign in")).toBe(true);
    expect(nameMatches("Order History", "order-history")).toBe(true);
    expect(nameMatches("Orders", "Products")).toBe(false);
  });

  it("names colour families", () => {
    expect(hueOf("#15803d")).toBe("green");
    expect(hueOf("#2563eb")).toBe("blue");
    expect(hueOf("#dc2626")).toBe("red");
    expect(hueOf("#7c3aed")).toBe("purple");
    expect(hueOf("#ea580c")).toBe("orange");
    expect(hueOf("#6b7280")).toBe("gray");
  });

  it("scores the resulting spec, not the exact ops", () => {
    const c = cases.find((x) => x.id === "req-add-feature")!;
    const before = baseSpec(c);
    const ops = [{ op: "addFeature" as const, name: "Wishlist", description: "", priority: "later" as const, complexity: "small" as const }];
    const applied = applySpecOps(before, ops);
    expect(applied.ok).toBe(true);
    expect(scoreModuleCase(c.expect, applied.spec, ops).every((x) => x.pass)).toBe(true);
    // Nothing applied: the same expectations fail.
    expect(scoreModuleCase(c.expect, before, []).some((x) => !x.pass)).toBe(true);
    // A failed draft fails every spec check.
    expect(scoreModuleCase({ features: ["Wishlist"] }, null, []).every((x) => !x.pass)).toBe(true);
  });

  it("checks permissions by role name, action and resource", () => {
    const c = cases.find((x) => x.id === "be-perm-admin-delete")!;
    const before = baseSpec(c);
    const draft = mockModuleDraft("backend", before, c.prompt);
    const applied = applySpecOps(before, draft.ops);
    expect(applied.ok).toBe(true);
    const checks = scoreModuleCase(c.expect, applied.spec, draft.ops);
    expect(checks.filter((x) => !x.pass).map((x) => x.label)).toEqual([]);
  });

  it("requires no ops for a question", () => {
    expect(scoreModuleCase({ noOps: true }, baseSpec({ id: "q", base: "blank" }), [])[0]!.pass).toBe(true);
    expect(scoreModuleCase({ noOps: true }, null, [])[0]!.pass).toBe(false);
  });

  it("the offline design agent understands hex colours and moods", () => {
    const blank = baseSpec({ id: "d", base: "blank" });
    expect(mockModuleDraft("design", blank, "Set the primary colour to #e11d48").ops[0]).toEqual({
      op: "setColor",
      token: "primary",
      value: "#e11d48",
    });
    expect(mockModuleDraft("design", blank, "Make it feel calm and trustworthy for a health clinic").ops[0]).toMatchObject({
      op: "applyPreset",
      preset: "calm-health",
    });
  });
});
