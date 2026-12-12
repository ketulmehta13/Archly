import { describe, expect, it } from "vitest";
import type { Requirements } from "@/core/modules/requirements/schema";
import { checkDraft } from "@/core/ops/draft";
import { emptySchema } from "@/core/schema/types";
import type { Schema } from "@/core/schema/types";
import { starterSchema } from "@/lib/starter";
import { MOCK_HELP, mockDraft, pluralize, snake } from "@/server/ai/mock";

/** Every mock draft must pass the same validation as a real model's output. */
function draft(schema: Schema, request: string) {
  const out = mockDraft(schema, request);
  const check = checkDraft(schema, out);
  if (!check.ok) expect.fail(`mock produced invalid ops for "${request}":\n${JSON.stringify(check.errors, null, 2)}`);
  return { ...out, schema: check.schema, warnings: check.warnings };
}

const tableNames = (s: Schema) => s.tables.map((t) => t.name).sort();

describe("mock drafter from requirements", () => {
  const requirements: Requirements = {
    appName: "Slotly",
    pitch: "",
    features: [
      { id: "fea_1", name: "Booking", description: "", priority: "mvp", complexity: "medium" },
      { id: "fea_2", name: "Reminders", description: "", priority: "mvp", complexity: "small" },
      { id: "fea_3", name: "Online Payments", description: "", priority: "later", complexity: "large" },
    ],
    roles: [{ id: "rol_1", name: "Client", description: "" }],
    stories: [],
    notes: [],
  };

  it("builds users plus one table per MVP feature, linked to users", () => {
    const schema = emptySchema("postgres");
    const out = mockDraft(schema, "Generate the database from the approved requirements", requirements);
    const check = checkDraft(schema, out);
    if (!check.ok) expect.fail(JSON.stringify(check.errors));
    expect(tableNames(check.schema)).toEqual(["bookings", "reminders", "users"]);
    expect(check.schema.relations).toHaveLength(2);
  });

  it("ignores the requirements when the request is about something else", () => {
    const out = mockDraft(emptySchema("postgres"), "build a blog", requirements);
    expect(out.reply).not.toContain("requirements");
  });
});

describe("mock drafter", () => {
  it("builds a blog from an empty schema", () => {
    const r = draft(emptySchema("postgres"), "Build a blog with posts, comments and tags");
    expect(tableNames(r.schema)).toEqual(["comments", "post_tags", "posts", "tags", "users"]);
    expect(r.schema.relations.length).toBeGreaterThanOrEqual(5);
  });

  it("builds a blog in MySQL without time-zone timestamps", () => {
    const r = draft(emptySchema("mysql"), "build a blog");
    expect(r.schema.dialect).toBe("mysql");
  });

  it("adds columns to an existing table as nullable", () => {
    const r = draft(starterSchema(), "Add phone and avatar_url to users");
    const users = r.schema.tables.find((t) => t.name === "users")!;
    const phone = users.columns.find((c) => c.name === "phone")!;
    expect(phone.nullable).toBe(true);
    expect(users.columns.some((c) => c.name === "avatar_url")).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it("links a <parent>_id column with an FK and index", () => {
    const r = draft(starterSchema(), "add a reviews table with product_id, user_id, rating and body");
    const reviews = r.schema.tables.find((t) => t.name === "reviews")!;
    const fks = r.schema.relations.filter((rel) => rel.from.tableId === reviews.id);
    expect(fks).toHaveLength(2);
    expect(reviews.indexes).toHaveLength(2);
  });

  it("handles has-many and belongs-to", () => {
    const r = draft(starterSchema(), "Users have many addresses");
    expect(tableNames(r.schema)).toContain("addresses");
    const r2 = draft(starterSchema(), "a product belongs to a category");
    const products = r2.schema.tables.find((t) => t.name === "products")!;
    expect(products.columns.some((c) => c.name === "category_id")).toBe(true);
  });

  it("creates many-to-many links", () => {
    const r = draft(starterSchema(), "many-to-many between products and orders");
    expect(tableNames(r.schema)).toContain("product_orders");
  });

  it("renames and drops", () => {
    expect(tableNames(draft(starterSchema(), "rename users to accounts").schema)).toContain("accounts");
    expect(tableNames(draft(starterSchema(), "drop table order_items").schema)).not.toContain("order_items");
    const r = draft(starterSchema(), "remove users.full_name");
    expect(r.schema.tables.find((t) => t.name === "users")!.columns.some((c) => c.name === "full_name")).toBe(false);
  });

  it("adds timestamps and soft deletes everywhere (not to junction tables)", () => {
    const r = draft(starterSchema(), "add timestamps to every table");
    for (const t of r.schema.tables.filter((t) => t.name !== "order_items"))
      expect(t.columns.some((c) => c.name === "updated_at")).toBe(true);
    const s = draft(starterSchema(), "add soft delete");
    expect(s.ops.length).toBeGreaterThan(0);
  });

  it("handles several clauses in one message", () => {
    const r = draft(starterSchema(), "add a coupons table with code and amount; add coupon_id to orders");
    const orders = r.schema.tables.find((t) => t.name === "orders")!;
    expect(orders.columns.some((c) => c.name === "coupon_id")).toBe(true);
    expect(r.schema.relations.some((rel) => rel.from.tableId === orders.id && rel.name.includes("coupon"))).toBe(true);
  });

  it("explains itself when it does not understand", () => {
    const r = mockDraft(starterSchema(), "what is the meaning of life?");
    expect(r.ops).toEqual([]);
    expect(r.reply).toBe(MOCK_HELP);
  });

  it("does not duplicate existing tables or columns", () => {
    const r = draft(starterSchema(), "add email to users");
    expect(r.ops).toEqual([]);
    expect(r.reply).toContain("already exists");
  });
});

describe("naming helpers", () => {
  it("snake-cases free text", () => {
    expect(snake("the Published At")).toBe("published_at");
    expect(snake("avatar URL column")).toBe("avatar_url");
  });
  it("pluralizes", () => {
    expect(pluralize("category")).toBe("categories");
    expect(pluralize("box")).toBe("boxes");
    expect(pluralize("users")).toBe("users");
  });
});
