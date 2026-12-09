import { describe, expect, it } from "vitest";
import { buildEdges, buildNodes, columnIdFromHandle, handleId, TABLE_WIDTH } from "@/lib/graph";
import { placeMissing } from "@/lib/layout";
import { starterSchema } from "@/lib/starter";
import { apply, expectOk, table } from "../helpers";

const off = { collapseJunctions: false };
const on = { collapseJunctions: true };

function withTags() {
  return expectOk(
    apply(starterSchema(), [
      { op: "addTable", name: "tags", columns: [{ name: "id", type: { kind: "uuid" } }] },
      {
        op: "addRelation",
        from: { table: "products" },
        to: { table: "tags" },
        cardinality: "N-N",
        through: "product_tags",
      },
    ]),
  );
}

describe("graph mapping", () => {
  it("maps every table and enum to a node with column flags", () => {
    const s = starterSchema();
    const nodes = buildNodes(s, {}, off);
    expect(nodes).toHaveLength(s.tables.length + s.enums.length);
    const orders = nodes.find((n) => n.id === table(s, "orders").id)!;
    expect(orders.type).toBe("table");
    if (orders.type !== "table") return;
    expect(orders.data.columns.find((c) => c.name === "user_id")).toMatchObject({
      fk: true,
      pk: false,
      typeLabel: "uuid",
    });
    expect(orders.data.columns.find((c) => c.name === "status")).toMatchObject({
      isEnum: true,
      typeLabel: "enum(order_status)",
    });
  });

  it("builds one edge per relation with cardinality and facing handles", () => {
    const s = starterSchema();
    const users = table(s, "users");
    const orders = table(s, "orders");
    const boxes = new Map([
      [users.id, { x: 0, width: TABLE_WIDTH }],
      [orders.id, { x: 500, width: TABLE_WIDTH }],
    ]);
    const edges = buildEdges(s, boxes, off);
    expect(edges).toHaveLength(s.relations.length);
    const e = edges.find((e) => e.source === orders.id && e.target === users.id)!;
    expect(e.data?.cardinality).toBe("1-N");
    // orders sits right of users: leave orders on its left, enter users on its right
    expect(e.sourceHandle?.endsWith(":l")).toBe(true);
    expect(e.targetHandle?.endsWith(":r")).toBe(true);
  });

  it("collapses junction tables into a single N-N edge on request", () => {
    const s = withTags();
    const junction = table(s, "product_tags");
    expect(buildNodes(s, {}, off).some((n) => n.id === junction.id)).toBe(true);
    expect(buildNodes(s, {}, on).some((n) => n.id === junction.id)).toBe(false);

    const edges = buildEdges(s, new Map(), on);
    expect(edges.filter((e) => e.source === junction.id)).toEqual([]);
    expect(edges.find((e) => e.data?.cardinality === "N-N")).toMatchObject({
      source: table(s, "products").id,
      target: table(s, "tags").id,
    });
  });

  it("round-trips handle ids", () => {
    expect(columnIdFromHandle(handleId("col_7", "l"))).toBe("col_7");
    expect(columnIdFromHandle(null)).toBeNull();
  });

  it("placeMissing only positions new nodes and is identity when nothing is missing", () => {
    const s = starterSchema();
    const all = Object.fromEntries([...s.tables, ...s.enums].map((x, i) => [x.id, { x: i * 10, y: 0 }]));
    expect(placeMissing(s, all)).toBe(all);
    const { [table(s, "orders").id]: _removed, ...partial } = all;
    const placed = placeMissing(s, partial);
    expect(Object.keys(placed)).toHaveLength(Object.keys(all).length);
    expect(placed[table(s, "users").id]).toBe(partial[table(s, "users").id]);
  });
});
