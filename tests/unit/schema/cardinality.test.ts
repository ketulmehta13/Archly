import { describe, expect, it } from "vitest";
import { findManyToMany, relationCardinality } from "@/core/schema/cardinality";
import { apply, expectOk, shopSchema, table } from "../helpers";

describe("cardinality", () => {
  it("derives 1-N for a plain FK and 1-1 for a unique FK", () => {
    const s = expectOk(
      apply(shopSchema(), [
        {
          op: "addTable",
          name: "profiles",
          columns: [
            { name: "id", type: { kind: "uuid" } },
            { name: "user_id", type: { kind: "uuid" } },
          ],
        },
        {
          op: "addRelation",
          from: { table: "profiles", columns: ["user_id"] },
          to: { table: "users" },
          cardinality: "1-1",
        },
      ]),
    );
    expect(relationCardinality(s, s.relations[0]!)).toBe("1-N");
    expect(relationCardinality(s, s.relations[1]!)).toBe("1-1");
  });

  it("treats an FK that is the whole primary key as 1-1", () => {
    const s = expectOk(
      apply(shopSchema(), [
        {
          op: "addTable",
          name: "settings",
          columns: [{ name: "user_id", type: { kind: "uuid" } }],
          primaryKey: ["user_id"],
        },
        { op: "addRelation", from: { table: "settings", columns: ["user_id"] }, to: { table: "users" } },
      ]),
    );
    expect(relationCardinality(s, s.relations[1]!)).toBe("1-1");
  });

  it("detects N-N junction tables, allowing defaulted metadata columns", () => {
    const s = expectOk(
      apply(shopSchema(), [
        { op: "addTable", name: "tags", columns: [{ name: "id", type: { kind: "uuid" } }] },
        {
          op: "addRelation",
          from: { table: "orders" },
          to: { table: "tags" },
          cardinality: "N-N",
          through: "order_tags",
        },
        {
          op: "addColumn",
          table: "order_tags",
          column: {
            name: "created_at",
            type: { kind: "timestamp", withTimezone: true },
            default: { kind: "now" },
          },
        },
      ]),
    );
    const m = findManyToMany(s);
    expect(m).toHaveLength(1);
    expect(m[0]!.junctionTableId).toBe(table(s, "order_tags").id);
    expect(m[0]!.tableIds).toEqual([table(s, "orders").id, table(s, "tags").id]);
  });

  it("does not treat a table with required payload columns as a junction", () => {
    const s = expectOk(
      apply(shopSchema(), [
        { op: "addTable", name: "tags", columns: [{ name: "id", type: { kind: "uuid" } }] },
        {
          op: "addRelation",
          from: { table: "orders" },
          to: { table: "tags" },
          cardinality: "N-N",
          through: "order_tags",
        },
        { op: "addColumn", table: "order_tags", column: { name: "weight", type: { kind: "int" } } },
      ]),
    );
    expect(findManyToMany(s)).toEqual([]);
  });
});
