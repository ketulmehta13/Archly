import { describe, expect, it } from "vitest";
import { applySpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { sequentialIds } from "@/core/schema/ids";
import { checkSpec, crossModuleIssues, gradeOf, specHealth } from "@/core/spec/consistency";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { build } from "../helpers";

const ctx = () => ({ newId: sequentialIds(700) });

function apply(spec: Spec, ops: SpecOp[]): Spec {
  const r = applySpecOps(spec, ops, ctx());
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.code}: ${e.message}`).join("; "));
  return r.spec;
}

const ordersDb = () =>
  build([
    {
      op: "addTable",
      name: "orders",
      columns: [
        { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
        { name: "total", type: { kind: "int" } },
      ],
      primaryKey: ["id"],
    },
  ]);

const base = () =>
  apply(joinSpec(ordersDb(), emptyExtras()), [
    { op: "setAppInfo", appName: "Shop", pitch: "Sell things." },
    { op: "addRole", name: "Customer" },
    { op: "addRole", name: "Admin" },
    { op: "addFeature", name: "Checkout", priority: "mvp" },
  ]);

const rules = (spec: Spec) => crossModuleIssues(spec).map((i) => i.rule);

describe("consistency engine", () => {
  it("flags an MVP feature with no linked table and offers to link matching ones", () => {
    let spec = base();
    expect(rules(spec)).toContain("feature-no-table");
    spec = apply(spec, [{ op: "addFeature", name: "Orders", priority: "mvp" }]);
    const issue = crossModuleIssues(spec).find((i) => i.id.startsWith("x:feature-no-table") && i.message.includes("Orders"));
    expect(issue?.fix?.ops[0]).toMatchObject({ op: "tagTable", table: "orders" });
  });

  it("follows a feature from its tables to endpoints and pages", () => {
    let spec = apply(base(), [{ op: "tagTable", table: "orders", features: ["Checkout"] }, { op: "addEndpoint", method: "GET", path: "/health", resource: "health" }]);
    expect(rules(spec)).toContain("feature-no-endpoint");
    spec = apply(spec, [{ op: "generateCrud", table: "orders" }]);
    expect(rules(spec)).not.toContain("feature-no-endpoint");
    spec = apply(spec, [{ op: "addPage", name: "About", route: "/about" }]);
    expect(rules(spec)).toContain("feature-no-page");
    spec = apply(spec, [{ op: "generatePages", from: "endpoints" }]);
    expect(rules(spec)).not.toContain("feature-no-page");
  });

  it("flags a role left out once access is spelled out", () => {
    let spec = apply(base(), [{ op: "generateCrud", table: "orders", roles: ["Admin"] }]);
    const stranded = crossModuleIssues(spec).filter((i) => i.rule === "role-no-access");
    expect(stranded.map((i) => i.message)).toEqual([expect.stringContaining("Customer")]);
    spec = apply(spec, [{ op: "setPermission", role: "Customer", resource: "orders", actions: ["read"] }]);
    expect(rules(spec)).not.toContain("role-no-access");
  });

  it("includes database lint and every module, without duplicates", () => {
    const spec = apply(joinSpec(build([{ op: "addTable", name: "notes", columns: [{ name: "body", type: { kind: "text" } }], primaryKey: [] }]), emptyExtras()), []);
    const issues = checkSpec(spec);
    expect(issues.some((i) => i.module === "database" && i.id.startsWith("db:"))).toBe(true);
    expect(new Set(issues.map((i) => i.id)).size).toBe(issues.length);
    const order = { error: 0, warning: 1, info: 2 };
    expect(issues.map((i) => order[i.severity])).toEqual([...issues.map((i) => order[i.severity])].sort((a, b) => a - b));
  });
});

describe("health score", () => {
  it("is 0 for an empty spec and grows as modules fill in", () => {
    const empty = specHealth(joinSpec(build([]), emptyExtras()));
    expect(empty.score).toBe(0);
    expect(empty.grade).toBe("starting");
    const some = specHealth(apply(base(), [{ op: "generateCrud", table: "orders" }]));
    expect(some.score).toBeGreaterThan(empty.score);
    expect(some.modules.find((m) => m.module === "requirements")!.score).toBeGreaterThan(0);
    expect(some.score).toBeLessThanOrEqual(100);
  });

  it("grades by score", () => {
    expect([gradeOf(90), gradeOf(70), gradeOf(45), gradeOf(10)]).toEqual(["ready", "good", "needs-work", "starting"]);
  });
});
