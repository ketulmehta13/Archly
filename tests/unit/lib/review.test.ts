import { describe, expect, it } from "vitest";
import { summarizeDiff } from "@/core/ops/changes";
import { buildEdges, buildNodes } from "@/lib/graph";
import { annotateEdges, annotateNodes, mergeForReview, previewOps } from "@/lib/review";
import { starterSchema } from "@/lib/starter";

const opts = { collapseJunctions: false };

describe("draft review", () => {
  it("previews ops without touching the input schema", () => {
    const before = starterSchema();
    const snapshot = JSON.stringify(before);
    const p = previewOps(before, [
      { op: "addColumn", table: "users", column: { name: "phone", type: { kind: "text" }, nullable: true } },
      { op: "dropColumn", table: "users", column: "full_name" },
    ]);
    expect(JSON.stringify(before)).toBe(snapshot);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const users = p.merged.tables.find((t) => t.name === "users")!;
    // The removed column is merged back in so it can be shown struck through.
    expect(users.columns.map((c) => c.name)).toEqual(["id", "email", "created_at", "phone", "full_name"]);
    const kinds = Object.values(p.changes.columns).sort();
    expect(kinds).toEqual(["added", "removed"]);
  });

  it("keeps removed tables and their relations in the merged view", () => {
    const before = starterSchema();
    const p = previewOps(before, [
      { op: "dropRelation", name: "fk_order_items_order_id" },
      { op: "dropRelation", name: "fk_order_items_product_id" },
      { op: "dropTable", table: "order_items" },
    ]);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.after.tables.some((t) => t.name === "order_items")).toBe(false);
    expect(p.merged.tables.some((t) => t.name === "order_items")).toBe(true);
    expect(p.merged.relations).toHaveLength(before.relations.length);
  });

  it("reports errors for an invalid subset of ops", () => {
    const p = previewOps(starterSchema(), [{ op: "addIndex", table: "reviews", columns: ["x"] }]);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.errors[0]!.code).toBe("TABLE_NOT_FOUND");
  });

  it("annotates nodes, columns and edges with their change", () => {
    const before = starterSchema();
    const p = previewOps(before, [
      { op: "renameTable", table: "products", to: "items" },
      { op: "addTable", name: "notes", columns: [{ name: "id", type: { kind: "uuid" } }], primaryKey: ["id"] },
    ]);
    if (!p.ok) throw new Error("expected ok");
    const nodes = annotateNodes(buildNodes(p.merged, {}, opts), p.changes);
    const byName = (n: string) => nodes.find((x) => x.type === "table" && x.data.name === n)!;
    expect(byName("items").data.change).toBe("modified");
    expect(byName("notes").data.change).toBe("added");
    expect(byName("users").data.change).toBeUndefined();
    const edges = annotateEdges(buildEdges(p.merged, new Map(), opts), p.changes);
    expect(edges.every((e) => e.data?.change === undefined)).toBe(true);
  });

  it("merge is the identity when nothing was removed", () => {
    const s = starterSchema();
    expect(mergeForReview(s, s)).toEqual(s);
  });
});

describe("summarizeDiff", () => {
  it("ignores the columns of dropped tables", () => {
    const before = starterSchema();
    const p = previewOps(before, [
      { op: "dropRelation", name: "fk_order_items_order_id" },
      { op: "dropRelation", name: "fk_order_items_product_id" },
      { op: "dropTable", table: "order_items" },
      { op: "renameTable", table: "products", to: "items" },
    ]);
    if (!p.ok) throw new Error("expected ok");
    expect(summarizeDiff(before, p.after).parts).toEqual(["~1 table", "−1 table", "−2 relations"]);
  });

  it("counts changes per entity kind", () => {
    const before = starterSchema();
    const p = previewOps(before, [
      { op: "addTable", name: "a", columns: [{ name: "id", type: { kind: "uuid" } }], primaryKey: ["id"] },
      { op: "addTable", name: "b", columns: [{ name: "id", type: { kind: "uuid" } }], primaryKey: ["id"] },
      { op: "renameColumn", table: "users", column: "full_name", to: "name" },
    ]);
    if (!p.ok) throw new Error("expected ok");
    const s = summarizeDiff(before, p.after);
    // users only gained a renamed column: counted once, as a column change.
    expect(s.parts).toEqual(["+2 tables", "~1 column"]);
    expect(s.added).toBe(2);
    expect(s.modified).toBe(1);
  });
});
