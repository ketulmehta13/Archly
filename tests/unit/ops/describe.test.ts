import { describe, expect, it } from "vitest";
import { describeOp, opTone } from "@/core/ops/describe";
import { schemaToText } from "@/core/schema/describe";
import { emptySchema } from "@/core/schema/types";
import { starterSchema } from "@/lib/starter";

describe("describeOp", () => {
  it("summarises ops in one line", () => {
    expect(
      describeOp({ op: "addTable", name: "posts", columns: [{ name: "id", type: { kind: "uuid" } }] }),
    ).toBe("Add table posts (1 column)");
    expect(
      describeOp({ op: "addColumn", table: "users", column: { name: "bio", type: { kind: "string", length: 80 } } }),
    ).toBe("Add column users.bio string(80)");
    expect(describeOp({ op: "changeColumn", table: "t", column: "c", set: { nullable: false, default: null } })).toBe(
      "Change t.c: not null, no default",
    );
    expect(describeOp({ op: "addRelation", from: { table: "a" }, to: { table: "b" }, cardinality: "N-N" })).toBe(
      "Link a ↔ b (many-to-many)",
    );
    expect(describeOp({ op: "changeEnum", enum: "s", addValues: ["x"] })).toBe("Change enum s: add x");
  });

  it("classifies tone", () => {
    expect(opTone({ op: "dropTable", table: "x" })).toBe("remove");
    expect(opTone({ op: "addIndex", table: "x", columns: ["a"] })).toBe("add");
    expect(opTone({ op: "renameTable", table: "x", to: "y" })).toBe("change");
  });
});

describe("schemaToText", () => {
  it("renders an empty schema", () => {
    expect(schemaToText(emptySchema("mysql"))).toBe("dialect: mysql\n(empty schema: no tables yet)");
  });

  it("renders tables, enums, keys and relations by name", () => {
    const text = schemaToText(starterSchema());
    expect(text).toContain("enum order_status: pending | paid | shipped | cancelled");
    expect(text).toContain("table order_items");
    expect(text).toContain("primary key (order_id, product_id)");
    expect(text).toMatch(/email string\(255\) not null unique/);
    expect(text).toMatch(/orders\(user_id\) -> users\(id\) \[1-N\]/);
    expect(text).not.toMatch(/\b(tbl|col|rel)_\d/);
  });
});
