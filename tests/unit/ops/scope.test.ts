import { describe, expect, it } from "vitest";
import { scopeInstruction, scopeViolations } from "@/core/ops/scope";
import type { Op } from "@/core/ops/types";
import { build } from "../helpers";

const id = { name: "id", type: { kind: "uuid" as const }, default: { kind: "uuid" as const } };

const schema = build([
  { op: "addEnum", name: "order_status", values: ["new", "paid"] },
  { op: "addEnum", name: "mood", values: ["happy"] },
  { op: "addTable", name: "users", columns: [id, { name: "mood", type: { kind: "enum", enum: "mood" } as never }] },
  {
    op: "addTable",
    name: "orders",
    columns: [
      id,
      { name: "user_id", type: { kind: "uuid" } },
      { name: "status", type: { kind: "enum", enum: "order_status" } as never },
    ],
  },
  { op: "addRelation", name: "fk_orders_user", from: { table: "orders", columns: ["user_id"] }, to: { table: "users" } },
]);

const codes = (ops: Op[], focus = "orders") => scopeViolations(schema, ops, focus).map((e) => e.opIndex);

describe("scopeViolations", () => {
  it("allows changes to the focused table, matched case-insensitively", () => {
    expect(
      codes(
        [
          { op: "addColumn", table: "Orders", column: { name: "note", type: { kind: "text" }, nullable: true } },
          { op: "addIndex", table: "orders", columns: ["status"] },
          { op: "changeEnum", enum: "order_status", addValues: ["shipped"] },
          { op: "dropRelation", name: "fk_orders_user" },
        ],
        "ORDERS",
      ),
    ).toEqual([]);
  });

  it("rejects changes to other existing tables", () => {
    const errors = scopeViolations(
      schema,
      [
        { op: "addColumn", table: "users", column: { name: "phone", type: { kind: "text" }, nullable: true } },
        { op: "dropTable", table: "users" },
        { op: "changeEnum", enum: "mood", addValues: ["sad"] },
      ],
      "orders",
    );
    expect(errors.map((e) => e.opIndex)).toEqual([0, 1, 2]);
    expect(errors[0]!.code).toBe("OUT_OF_SCOPE");
    expect(errors[0]!.message).toContain("scoped to table 'orders'");
    expect(errors[0]!.message).toContain("'users'");
  });

  it("lets new tables link to the focus, but not new FKs on other tables", () => {
    expect(
      codes([
        { op: "addTable", name: "refunds", columns: [id, { name: "order_id", type: { kind: "uuid" } }] },
        { op: "addRelation", from: { table: "refunds", columns: ["order_id"] }, to: { table: "orders" } },
        { op: "addIndex", table: "refunds", columns: ["order_id"] },
        { op: "addRelation", from: { table: "orders", columns: ["user_id"] }, to: { table: "users" } },
      ]),
    ).toEqual([]);
    expect(codes([{ op: "addRelation", from: { table: "users", columns: ["id"] }, to: { table: "orders" } }])).toEqual(
      [0],
    );
  });

  it("follows renames and N-N junctions", () => {
    expect(
      codes([
        { op: "renameTable", table: "orders", to: "purchases" },
        { op: "addColumn", table: "purchases", column: { name: "note", type: { kind: "text" }, nullable: true } },
        { op: "addTable", name: "tags", columns: [id] },
        { op: "addRelation", from: { table: "purchases" }, to: { table: "tags" }, cardinality: "N-N", through: "purchase_tags" },
        { op: "addIndex", table: "purchase_tags", columns: ["tag_id"] },
      ]),
    ).toEqual([]);
    expect(
      codes([{ op: "addRelation", from: { table: "users" }, to: { table: "users" }, cardinality: "N-N", through: "friends" }]),
    ).toEqual([0]);
  });

  it("is a no-op for an unknown focus, and explains the scope to the model", () => {
    expect(codes([{ op: "dropTable", table: "users" }], "nope")).toEqual([]);
    expect(scopeInstruction("orders")).toContain('selected the table "orders"');
  });
});
