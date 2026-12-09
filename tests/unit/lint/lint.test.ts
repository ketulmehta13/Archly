import { describe, expect, it } from "vitest";
import { applyOps } from "@/core/ops/apply";
import type { Op } from "@/core/ops/types";
import { DIALECTS } from "@/core/schema/types";
import { lintSchema, safeFixOps, SAFE_FIX_RULES, toCamel, toSnake } from "@/core/lint";
import type { LintRule } from "@/core/lint";
import { buildTemplate, TEMPLATES } from "@/core/templates";
import { build, expectOk } from "../helpers";

const id = { name: "id", type: { kind: "uuid" as const }, default: { kind: "uuid" as const } };
const created = { name: "created_at", type: { kind: "timestamp" as const, withTimezone: true }, default: { kind: "now" as const } };

const rules = (ops: Op[]) => lintSchema(build(ops)).map((i) => i.rule);
const issuesOf = (ops: Op[], rule: LintRule) => lintSchema(build(ops)).filter((i) => i.rule === rule);

const usersAndPosts = (indexed: boolean): Op[] => [
  { op: "addTable", name: "users", columns: [id, created] },
  { op: "addTable", name: "posts", columns: [id, { name: "user_id", type: { kind: "uuid" } }, created] },
  { op: "addRelation", from: { table: "posts", columns: ["user_id"] }, to: { table: "users" } },
  ...(indexed ? [{ op: "addIndex", table: "posts", columns: ["user_id"] } as Op] : []),
];

describe("lintSchema", () => {
  it("finds an unindexed foreign key, and its fix removes the issue", () => {
    const [issue, ...rest] = issuesOf(usersAndPosts(false), "missing-fk-index");
    expect(rest).toHaveLength(0);
    expect(issue!.severity).toBe("warning");
    expect(issue!.aiPrompt).toBe("Add an index on posts(user_id).");
    const fixed = expectOk(applyOps(build(usersAndPosts(false)), issue!.fix!.ops));
    expect(lintSchema(fixed).filter((i) => i.rule === "missing-fk-index")).toEqual([]);
    expect(issuesOf(usersAndPosts(true), "missing-fk-index")).toEqual([]);
  });

  it("flags tables without a primary key", () => {
    const schema = build([{ op: "addTable", name: "logs", columns: [{ name: "line", type: { kind: "text" } }] }]);
    const s = { ...schema, tables: [{ ...schema.tables[0]!, primaryKey: [] }] };
    expect(lintSchema(s).map((i) => i.rule)).toContain("missing-primary-key");
  });

  it("flags redundant indexes covered by a longer index", () => {
    const ops: Op[] = [...usersAndPosts(true), { op: "addIndex", table: "posts", columns: ["user_id", "created_at"] }];
    const [issue] = issuesOf(ops, "redundant-index");
    expect(issue!.message).toContain("posts");
    const fixed = expectOk(applyOps(build(ops), issue!.fix!.ops));
    expect(lintSchema(fixed).filter((i) => i.rule === "redundant-index")).toEqual([]);
  });

  it("suggests created_at, but not on junction tables", () => {
    const ops: Op[] = [
      { op: "addTable", name: "posts", columns: [id, created] },
      { op: "addTable", name: "tags", columns: [id] },
      { op: "addRelation", from: { table: "posts" }, to: { table: "tags" }, cardinality: "N-N", through: "post_tags" },
    ];
    expect(issuesOf(ops, "missing-timestamps").map((i) => i.message)).toEqual([
      "tags doesn't record when rows were created",
    ]);
  });

  it("flags nullable status/slug columns unless they are documented", () => {
    const ops: Op[] = [
      {
        op: "addTable",
        name: "posts",
        columns: [
          id,
          created,
          { name: "slug", type: { kind: "string", length: 80 }, nullable: true },
          { name: "status", type: { kind: "string", length: 20 }, nullable: true, comment: "Null until reviewed." },
        ],
      },
    ];
    expect(issuesOf(ops, "nullable-required").map((i) => i.message)).toEqual(["posts.slug is nullable"]);
  });

  it("flags names that break the majority naming style and offers a rename", () => {
    const ops: Op[] = [
      { op: "addTable", name: "user_accounts", columns: [id, created, { name: "first_name", type: { kind: "text" } }] },
      { op: "addTable", name: "orders", columns: [id, created, { name: "orderTotal", type: { kind: "int" } }] },
    ];
    const [issue] = issuesOf(ops, "naming-case");
    expect(issue!.message).toContain("orders.orderTotal is camelCase");
    expect(issue!.fix!.ops).toEqual([{ op: "renameColumn", table: "orders", column: "orderTotal", to: "order_total" }]);
    expect(toSnake("orderTotalUSD")).toBe("order_total_usd");
    expect(toCamel("order_total")).toBe("orderTotal");
  });

  it("flags mixed singular/plural table names", () => {
    const ops: Op[] = ["users", "orders", "invoice", "address", "products"].map((name) => ({
      op: "addTable",
      name,
      columns: [id, created],
    }));
    // "address" ends in -ss, so it is (correctly) read as singular, not plural.
    expect(issuesOf(ops, "naming-plural").map((i) => i.message)).toEqual([
      "invoice is singular; most tables are plural",
      "address is singular; most tables are plural",
    ]);
  });

  it("spots repeating groups and lists stored as text (normalization)", () => {
    const ops: Op[] = [
      {
        op: "addTable",
        name: "customers",
        columns: [
          id,
          created,
          { name: "phone1", type: { kind: "string", length: 20 } },
          { name: "phone2", type: { kind: "string", length: 20 } },
          { name: "address_line1", type: { kind: "string", length: 120 } },
          { name: "address_line2", type: { kind: "string", length: 120 } },
          { name: "tag_ids", type: { kind: "text" } },
        ],
      },
    ];
    const r = rules(ops);
    expect(r.filter((x) => x === "repeating-group")).toHaveLength(1);
    expect(r).toContain("list-in-column");
    expect(issuesOf(ops, "repeating-group")[0]!.message).toBe("customers repeats phone as phone1, phone2");
  });

  it("sorts warnings before infos and keeps ids stable", () => {
    const a = lintSchema(build(usersAndPosts(false)));
    const b = lintSchema(build(usersAndPosts(false)));
    expect(a.map((i) => i.id)).toEqual(b.map((i) => i.id));
    const sev = b.map((i) => i.severity);
    expect(sev).toEqual([...sev].sort((x, y) => (x === y ? 0 : x === "warning" ? -1 : 1)));
  });

  it("applies every safe fix as one valid batch", () => {
    const ops: Op[] = [
      ...usersAndPosts(false),
      { op: "addTable", name: "tags", columns: [id] },
      { op: "addIndex", table: "posts", columns: ["user_id", "created_at"] },
      { op: "addIndex", table: "posts", columns: ["user_id"] },
    ];
    const schema = build(ops);
    const fixes = safeFixOps(lintSchema(schema));
    expect(fixes.length).toBeGreaterThan(0);
    const fixed = expectOk(applyOps(schema, fixes));
    expect(lintSchema(fixed).filter((i) => SAFE_FIX_RULES.has(i.rule))).toEqual([]);
  });

  for (const t of TEMPLATES)
    for (const dialect of DIALECTS)
      it(`has no warnings on the ${t.id} template (${dialect})`, () => {
        const warnings = lintSchema(buildTemplate(t.id, dialect)).filter((i) => i.severity === "warning");
        expect(warnings.map((w) => w.message)).toEqual([]);
      });
});
