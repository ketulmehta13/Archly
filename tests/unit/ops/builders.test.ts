import { describe, expect, it } from "vitest";
import {
  addForeignKeyOps,
  connectColumnsOps,
  dropColumnOps,
  dropEnumOps,
  dropTableOps,
  editColumnOps,
  freeName,
  newColumnOp,
  newTableOp,
  setRelationActionsOps,
} from "@/core/ops/builders";
import { buildTemplate } from "@/core/templates";
import { apply, column, expectOk, shopSchema, table } from "../helpers";

describe("op builders", () => {
  it("freeName suffixes until free (case-insensitive)", () => {
    expect(freeName("users", ["orders"])).toBe("users");
    expect(freeName("users", ["Users", "users_2"])).toBe("users_3");
  });

  it("newTableOp / newColumnOp produce applicable ops with unique names", () => {
    const s = shopSchema();
    const s2 = expectOk(apply(s, [newTableOp(s, "users")]));
    expect(s2.tables.map((t) => t.name)).toContain("users_2");
    const s3 = expectOk(apply(s2, [newColumnOp(s2, table(s2, "users").id)]));
    expect(column(s3, "users", "new_column").nullable).toBe(true);
  });

  it("dropTableOps removes incoming relations first", () => {
    const s = shopSchema();
    const ops = dropTableOps(s, table(s, "users").id);
    expect(ops.map((o) => o.op)).toEqual(["dropRelation", "dropTable"]);
    expect(expectOk(apply(s, ops)).tables.map((t) => t.name)).toEqual(["orders"]);
  });

  it("dropEnumOps converts columns that use the enum to strings, keeping defaults", () => {
    const s = buildTemplate("blog", "postgres");
    const def = s.enums.find((e) => e.name === "post_status")!;
    const ops = dropEnumOps(s, def.id);
    expect(ops.map((o) => o.op)).toEqual(["changeColumn", "dropEnum"]);
    const after = expectOk(apply(s, ops));
    expect(after.enums.map((e) => e.name)).not.toContain("post_status");
    const status = column(after, "posts", "status");
    expect(status.type).toEqual({ kind: "string", length: 32 });
    expect(status.default).toEqual({ kind: "literal", value: "draft" });
    // An unused enum is simply dropped.
    const plain = expectOk(apply(s, [{ op: "addEnum", name: "mood", values: ["ok"] }]));
    expect(dropEnumOps(plain, plain.enums.find((e) => e.name === "mood")!.id).map((o) => o.op)).toEqual(["dropEnum"]);
  });

  it("dropColumnOps unhooks relations and primary keys", () => {
    const s = shopSchema();
    expectOk(apply(s, dropColumnOps(s, table(s, "orders").id, column(s, "orders", "user_id").id)));
    const ops = dropColumnOps(s, table(s, "users").id, column(s, "users", "id").id);
    expect(ops.map((o) => o.op)).toEqual(["dropRelation", "changeColumn", "dropColumn"]);
    expectOk(apply(s, ops));
  });

  it("editColumnOps emits only what changed, rename last", () => {
    const s = shopSchema();
    const t = table(s, "users");
    const c = column(s, "users", "name");
    expect(editColumnOps(s, t.id, c.id, { nullable: true, unique: false })).toEqual([]);
    const ops = editColumnOps(s, t.id, c.id, { name: "full_name", type: { kind: "text" }, comment: "  " });
    expect(ops).toEqual([
      { op: "changeColumn", table: "users", column: "name", set: { type: { kind: "text" } } },
      { op: "renameColumn", table: "users", column: "name", to: "full_name" },
    ]);
    expectOk(apply(s, ops));
  });

  it("editColumnOps maps enum ids back to names", () => {
    const s = shopSchema();
    const ops = editColumnOps(s, table(s, "users").id, column(s, "users", "name").id, {
      type: { kind: "enum", enumId: s.enums[0]!.id },
    });
    expect(ops[0]).toMatchObject({ set: { type: { kind: "enum", enum: "order_status" } } });
  });

  it("setRelationActionsOps keeps the relation name", () => {
    const s = shopSchema();
    const s2 = expectOk(apply(s, setRelationActionsOps(s, s.relations[0]!.id, { onDelete: "restrict" })));
    expect(s2.relations[0]).toMatchObject({ name: "fk_orders_user_id", onDelete: "restrict" });
  });

  it("connectColumnsOps makes the key side the referenced side regardless of drag direction", () => {
    const base = expectOk(
      apply(shopSchema(), [
        {
          op: "addTable",
          name: "reviews",
          columns: [
            { name: "id", type: { kind: "uuid" } },
            { name: "author_id", type: { kind: "uuid" } },
          ],
        },
      ]),
    );
    const usersId = { tableId: table(base, "users").id, columnId: column(base, "users", "id").id };
    const authorId = { tableId: table(base, "reviews").id, columnId: column(base, "reviews", "author_id").id };
    for (const [a, b] of [
      [usersId, authorId],
      [authorId, usersId],
    ] as const) {
      expect(connectColumnsOps(base, a, b)[0]).toMatchObject({
        from: { table: "reviews", columns: ["author_id"] },
        to: { table: "users", columns: ["id"] },
      });
    }
  });

  it("addForeignKeyOps creates a typed FK column, relation and index", () => {
    const base = expectOk(
      apply(shopSchema(), [{ op: "addTable", name: "reviews", columns: [{ name: "id", type: { kind: "uuid" } }] }]),
    );
    const s = expectOk(apply(base, addForeignKeyOps(base, table(base, "reviews").id, table(base, "users").id)));
    expect(column(s, "reviews", "user_id").type).toEqual({ kind: "uuid" });
    expect(s.relations.at(-1)).toMatchObject({ name: "fk_reviews_user_id", onDelete: "cascade" });
    expect(table(s, "reviews").indexes[0]!.name).toBe("idx_reviews_user_id");
  });

  it("addForeignKeyOps refuses targets without a single-column key", () => {
    const s = expectOk(
      apply(shopSchema(), [
        {
          op: "addTable",
          name: "pairs",
          columns: [
            { name: "a", type: { kind: "int" } },
            { name: "b", type: { kind: "int" } },
          ],
          primaryKey: ["a", "b"],
        },
      ]),
    );
    expect(() => addForeignKeyOps(s, table(s, "users").id, table(s, "pairs").id)).toThrow(/single-column/);
  });
});
