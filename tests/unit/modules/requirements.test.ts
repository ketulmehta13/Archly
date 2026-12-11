import { describe, expect, it } from "vitest";
import { suggestTableTags } from "@/core/modules/database/tags";
import { estimate, validateRequirements } from "@/core/modules/requirements/validate";
import { requirementsToText } from "@/core/modules/requirements/prompt";
import { applySpecOps, parseSpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { sequentialIds } from "@/core/schema/ids";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { build } from "../helpers";

const ctx = () => ({ newId: sequentialIds(100) });

const shopTables = build([
  {
    op: "addTable",
    name: "customers",
    columns: [{ name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } }],
    primaryKey: ["id"],
  },
  {
    op: "addTable",
    name: "orders",
    columns: [{ name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } }],
    primaryKey: ["id"],
  },
]);

function apply(spec: Spec, ops: SpecOp[]): Spec {
  const r = applySpecOps(spec, ops, ctx());
  if (!r.ok) throw new Error(r.errors.map((e) => e.message).join("; "));
  return r.spec;
}

const base = (): Spec => joinSpec(shopTables, emptyExtras());

const shop: SpecOp[] = [
  { op: "setAppInfo", appName: "Shopfront", pitch: "Buy things." },
  { op: "addFeature", name: "Order History", description: "Past orders.", complexity: "small" },
  { op: "addFeature", name: "Reviews", priority: "later", complexity: "medium" },
  { op: "addRole", name: "Customer" },
  { op: "addStory", role: "Customer", want: "see my past orders", feature: "Order History" },
];

describe("requirements ops", () => {
  it("adds features, roles and stories by name and resolves ids", () => {
    const s = apply(base(), shop);
    const r = s.requirements;
    expect(r.appName).toBe("Shopfront");
    expect(r.features.map((f) => [f.name, f.priority, f.complexity])).toEqual([
      ["Order History", "mvp", "small"],
      ["Reviews", "later", "medium"],
    ]);
    expect(r.stories[0]!.roleId).toBe(r.roles[0]!.id);
    expect(r.stories[0]!.featureId).toBe(r.features[0]!.id);
    // The database is untouched (same reference).
    expect(s.database).toBe(shopTables);
  });

  it("rejects duplicates and unknown references with actionable errors", () => {
    const s = apply(base(), shop);
    const r = applySpecOps(
      s,
      [
        { op: "addFeature", name: "order history" },
        { op: "addStory", role: "Admin", want: "do things" },
      ],
      ctx(),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => [e.opIndex, e.code])).toEqual([
      [0, "DUPLICATE_ITEM"],
      [1, "ITEM_NOT_FOUND"],
    ]);
    expect(r.errors[1]!.message).toContain("'Customer'");
  });

  it("renames keep ids, so stories and tags follow", () => {
    let s = apply(base(), shop);
    s = apply(s, [{ op: "tagTable", table: "orders", features: ["Order History"], roles: ["Customer"] }]);
    const featureId = s.requirements.features[0]!.id;
    s = apply(s, [{ op: "updateFeature", feature: "Order History", name: "Orders" }]);
    expect(s.requirements.features[0]!.id).toBe(featureId);
    expect(s.requirements.stories[0]!.featureId).toBe(featureId);
    expect(s.tableTags[shopTables.tables[1]!.id]!.features).toEqual([featureId]);
  });

  it("removing a role drops its stories and every reference to it", () => {
    let s = apply(base(), shop);
    s = apply(s, [{ op: "tagTable", table: "orders", roles: ["Customer"], features: ["Order History"] }]);
    const r = applySpecOps(s, [{ op: "removeRole", role: "Customer" }], ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.spec.requirements.roles).toEqual([]);
    expect(r.spec.requirements.stories).toEqual([]);
    expect(r.spec.tableTags[shopTables.tables[1]!.id]!.roles).toEqual([]);
    expect(r.warnings[0]!.message).toContain("Removed 1 story");
  });

  it("removing a feature unlinks stories and table tags", () => {
    let s = apply(base(), shop);
    s = apply(s, [{ op: "tagTable", table: "orders", features: ["Order History"] }]);
    s = apply(s, [{ op: "removeFeature", feature: "Order History" }]);
    expect(s.requirements.stories[0]!.featureId).toBeNull();
    expect(s.tableTags[shopTables.tables[1]!.id]).toBeUndefined();
  });

  it("updates and removes stories and notes by id", () => {
    let s = apply(base(), [...shop, { op: "addNote", category: "security", text: "Hash passwords." }]);
    const story = s.requirements.stories[0]!;
    s = apply(s, [{ op: "updateStory", story: story.id, soThat: "I can track deliveries", feature: null }]);
    expect(s.requirements.stories[0]).toMatchObject({ soThat: "I can track deliveries", featureId: null });
    s = apply(s, [
      { op: "removeStory", story: story.id },
      { op: "removeNote", note: s.requirements.notes[0]!.id },
    ]);
    expect(s.requirements.stories).toEqual([]);
    expect(s.requirements.notes).toEqual([]);
  });

  it("parses requirements ops and keeps other modules out of a scoped batch", () => {
    expect(parseSpecOps([{ op: "addRole", name: "Admin" }], ["requirements"]).ok).toBe(true);
    const r = parseSpecOps([{ op: "dropTable", table: "orders" }], ["requirements"]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.code).toBe("OUT_OF_SCOPE");
    const bad = parseSpecOps([{ op: "addFeature", name: "X", priority: "urgent" }], ["requirements"]);
    expect(bad.ok).toBe(false);
  });
});

describe("requirements validator and estimate", () => {
  it("is silent for an empty module", () => {
    expect(validateRequirements(emptyExtras().requirements)).toEqual([]);
  });

  it("flags missing roles, MVP features without stories and unlinked stories", () => {
    const s = apply(base(), [
      { op: "addFeature", name: "Search" },
      { op: "addRole", name: "Visitor" },
      { op: "addStory", role: "Visitor", want: "browse" },
    ]);
    const rules = validateRequirements(s.requirements).map((i) => i.rule);
    expect(rules).toEqual(expect.arrayContaining(["no-app-name", "feature-no-story", "story-no-feature"]));
    expect(rules).not.toContain("no-roles");
  });

  it("estimates MVP effort from complexity", () => {
    const s = apply(base(), shop);
    expect(estimate(s.requirements)).toEqual({ mvpDays: 2, totalDays: 7, mvpWeeks: 1 });
  });

  it("renders requirements as prompt text with story ids", () => {
    const s = apply(base(), shop);
    const text = requirementsToText(s.requirements);
    expect(text).toContain("Order History [mvp, small]");
    expect(text).toContain(`${s.requirements.stories[0]!.id}: As Customer, I want to see my past orders`);
  });
});

describe("table tag suggestions", () => {
  it("links tables to features and roles by name, and only untagged tables", () => {
    const s = apply(base(), shop);
    const ops = suggestTableTags(s);
    expect(ops).toEqual([
      { op: "tagTable", table: "customers", roles: ["Customer"] },
      { op: "tagTable", table: "orders", features: ["Order History"] },
    ]);
    const tagged = apply(s, ops);
    expect(suggestTableTags(tagged)).toEqual([]);
  });
});
