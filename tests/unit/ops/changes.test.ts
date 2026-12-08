import { describe, expect, it } from "vitest";
import { diffSchemas, isEmptyChange } from "@/core/ops/changes";
import { apply, column, expectOk, shopSchema, table } from "../helpers";

describe("diffSchemas", () => {
  it("is empty for identical schemas", () => {
    const s = shopSchema();
    expect(isEmptyChange(diffSchemas(s, s))).toBe(true);
    expect(isEmptyChange(diffSchemas(s, structuredClone(s)))).toBe(true);
  });

  it("classifies added, removed and modified entities by id", () => {
    const before = shopSchema();
    const after = expectOk(
      apply(before, [
        { op: "addTable", name: "payments", columns: [{ name: "id", type: { kind: "uuid" } }] },
        { op: "renameColumn", table: "users", column: "name", to: "full_name" },
        { op: "dropRelation", name: "fk_orders_user_id" },
        { op: "dropIndex", table: "orders", name: "idx_orders_user_id" },
        { op: "changeEnum", enum: "order_status", addValues: ["refunded"] },
      ]),
    );
    const c = diffSchemas(before, after);

    expect(c.tables[table(after, "payments").id]).toBe("added");
    expect(c.tables[table(after, "users").id]).toBe("modified");
    expect(c.tables[table(after, "orders").id]).toBe("modified");
    // rename = modified, never remove + add
    expect(c.columns[column(after, "users", "full_name").id]).toBe("modified");
    expect(Object.values(c.columns).filter((k) => k === "removed")).toEqual([]);
    expect(c.relations[before.relations[0]!.id]).toBe("removed");
    expect(c.indexes[table(before, "orders").indexes[0]!.id]).toBe("removed");
    expect(c.enums[before.enums[0]!.id]).toBe("modified");
    // untouched column
    expect(c.columns[column(after, "users", "email").id]).toBeUndefined();
  });

  it("marks every column of a dropped table as removed", () => {
    const before = shopSchema();
    const after = expectOk(apply(before, [{ op: "dropTable", table: "orders" }]));
    const c = diffSchemas(before, after);
    expect(c.tables[table(before, "orders").id]).toBe("removed");
    for (const col of table(before, "orders").columns) expect(c.columns[col.id]).toBe("removed");
  });
});
