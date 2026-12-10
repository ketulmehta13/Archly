import { describe, expect, it } from "vitest";
import { generateMigration } from "@/core/codegen";
import type { Op } from "@/core/ops/types";
import {
  analyzeMigration,
  classifyTypeChange,
  findingsToMarkdown,
  findingsToSqlComments,
  type FindingCode,
  type SafetyFinding,
  type SafetyOptions,
} from "@/core/safety";
import type { Schema } from "@/core/schema/types";
import { starterSchema } from "@/lib/starter";
import { apply, expectOk } from "../helpers";

const base = starterSchema();
const mysqlBase: Schema = { ...base, dialect: "mysql" };
const after = (ops: Op[], from: Schema = base) => expectOk(apply(from, ops));
const run = (ops: Op[], from: Schema = base, opts?: SafetyOptions) => analyzeMigration(from, after(ops, from), opts);
const codes = (fs: SafetyFinding[]) => fs.map((f) => f.code);
const find = (fs: SafetyFinding[], code: FindingCode) => fs.find((f) => f.code === code);

describe("safety: no false alarms", () => {
  it("finds nothing when nothing changes", () => {
    expect(analyzeMigration(base, base)).toEqual([]);
  });

  it("finds nothing for purely additive changes", () => {
    const fs = run([
      { op: "addColumn", table: "users", column: { name: "bio", type: { kind: "text" }, nullable: true } },
      {
        op: "addColumn",
        table: "products",
        column: { name: "active", type: { kind: "boolean" }, default: { kind: "literal", value: true } },
      },
      {
        op: "addColumn",
        table: "orders",
        column: { name: "placed_at", type: { kind: "timestamp", withTimezone: true }, default: { kind: "now" } },
      },
      {
        op: "addTable",
        name: "reviews",
        columns: [
          { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
          { name: "product_id", type: { kind: "uuid" } },
        ],
      },
      { op: "addRelation", from: { table: "reviews", columns: ["product_id"] }, to: { table: "products" } },
      { op: "addIndex", table: "reviews", columns: ["product_id"] },
    ]);
    expect(fs).toEqual([]);
  });
});

describe("safety: drops and renames", () => {
  it("flags a dropped table, and parents that other tables reference", () => {
    const leaf = run([
      { op: "dropRelation", name: "fk_order_items_order_id" },
      { op: "dropRelation", name: "fk_order_items_product_id" },
      { op: "dropTable", table: "order_items" },
    ]);
    expect(codes(leaf)).toEqual(["DROP_TABLE"]);
    expect(leaf[0]).toMatchObject({ severity: "danger", tables: ["order_items"] });

    const parent = run([
      { op: "dropRelation", name: "fk_order_items_product_id" },
      { op: "dropTable", table: "products" },
    ]);
    expect(find(parent, "REFERENCED_BY_OTHER_TABLES")!.tables).toContain("order_items");
  });

  it("flags a dropped column, and a drop + add that looks like a rename", () => {
    expect(codes(run([{ op: "dropColumn", table: "users", column: "full_name" }]))).toEqual(["DROP_COLUMN"]);
    const fs = run([
      { op: "dropColumn", table: "users", column: "full_name" },
      {
        op: "addColumn",
        table: "users",
        column: { name: "display_name", type: { kind: "string", length: 120 }, nullable: true },
      },
    ]);
    expect(find(fs, "POSSIBLE_RENAME_COLUMN")).toMatchObject({
      severity: "danger",
      columns: ["users.full_name", "users.display_name"],
    });
  });

  it("does not suspect a rename when the added column has another type", () => {
    const fs = run([
      { op: "dropColumn", table: "users", column: "full_name" },
      { op: "addColumn", table: "users", column: { name: "age", type: { kind: "int" }, nullable: true } },
    ]);
    expect(codes(fs)).not.toContain("POSSIBLE_RENAME_COLUMN");
  });

  it("treats a real RENAME as informational, never as a drop", () => {
    const fs = run([
      { op: "renameColumn", table: "users", column: "full_name", to: "name" },
      { op: "renameTable", table: "products", to: "items" },
    ]);
    expect(codes(fs).sort()).toEqual(["RENAME_COLUMN", "RENAME_TABLE"]);
    expect(fs.every((f) => f.severity === "info")).toBe(true);
  });

  it("flags a dropped table recreated under a new name with the same columns", () => {
    const fs = run([
      { op: "dropRelation", name: "fk_order_items_product_id" },
      { op: "dropTable", table: "products" },
      {
        op: "addTable",
        name: "items",
        columns: [
          { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
          { name: "sku", type: { kind: "string", length: 64 }, unique: true },
          { name: "name", type: { kind: "string", length: 200 } },
          { name: "price", type: { kind: "decimal", precision: 10, scale: 2 } },
          { name: "stock", type: { kind: "int" }, default: { kind: "literal", value: 0 } },
        ],
      },
    ]);
    expect(find(fs, "POSSIBLE_RENAME_TABLE")!.tables).toEqual(["products", "items"]);
  });
});

describe("safety: new columns", () => {
  const notNull: Op = { op: "addColumn", table: "users", column: { name: "age", type: { kind: "int" }, nullable: false } };

  it("flags NOT NULL without a default per dialect", () => {
    expect(find(run([notNull]), "ADD_NOT_NULL_WITHOUT_DEFAULT")!.severity).toBe("danger");
    const my = find(run([notNull], mysqlBase), "ADD_NOT_NULL_WITHOUT_DEFAULT")!;
    expect(my.severity).toBe("warning");
    expect(my.whyItMatters).toMatch(/implicit default/);
  });

  it("does not flag nullable columns or columns with a default", () => {
    const fs = run([
      { op: "addColumn", table: "users", column: { name: "a", type: { kind: "int" }, nullable: true } },
      { op: "addColumn", table: "users", column: { name: "b", type: { kind: "int" }, default: { kind: "literal", value: 0 } } },
    ]);
    expect(fs).toEqual([]);
  });

  it("flags a volatile uuid default on Postgres only", () => {
    const op: Op = {
      op: "addColumn",
      table: "users",
      column: { name: "token", type: { kind: "uuid" }, default: { kind: "uuid" } },
    };
    expect(codes(run([op]))).toEqual(["ADD_COLUMN_VOLATILE_DEFAULT"]);
    expect(run([op], mysqlBase)).toEqual([]);
  });
});

describe("safety: column changes", () => {
  it("flags nullable → NOT NULL with the backfill pattern, but not the reverse", () => {
    const fs = run([{ op: "changeColumn", table: "users", column: "full_name", set: { nullable: false } }]);
    const f = find(fs, "SET_NOT_NULL")!;
    expect(f.severity).toBe("danger");
    expect(f.saferAlternative).toMatch(/NOT VALID/);
    expect(run([{ op: "changeColumn", table: "products", column: "name", set: { nullable: true } }])).toEqual([]);
  });

  it("flags narrowing type changes as danger", () => {
    const fs = run([
      { op: "changeColumn", table: "users", column: "email", set: { type: { kind: "string", length: 100 } } },
      { op: "changeColumn", table: "products", column: "stock", set: { type: { kind: "smallint" } } },
      { op: "changeColumn", table: "products", column: "name", set: { type: { kind: "int" } } },
      {
        op: "changeColumn",
        table: "products",
        column: "price",
        set: { type: { kind: "decimal", precision: 10, scale: 0 } },
      },
    ]);
    const narrowed = fs.filter((f) => f.code === "TYPE_NARROWING").map((f) => f.columns[0]);
    expect(narrowed.sort()).toEqual(["products.name", "products.price", "products.stock", "users.email"]);
    expect(fs.every((f) => f.severity === "danger")).toBe(true);
  });

  it("flags widening that rewrites the table as a warning", () => {
    const fs = run([{ op: "changeColumn", table: "products", column: "stock", set: { type: { kind: "bigint" } } }]);
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ code: "TYPE_REWRITE", severity: "warning" });
  });

  it("knows which widenings are metadata-only on Postgres", () => {
    const ops: Op[] = [
      { op: "changeColumn", table: "users", column: "full_name", set: { type: { kind: "string", length: 255 } } },
      { op: "changeColumn", table: "products", column: "name", set: { type: { kind: "text" } } },
      {
        op: "changeColumn",
        table: "products",
        column: "price",
        set: { type: { kind: "decimal", precision: 14, scale: 2 } },
      },
    ];
    expect(run(ops)).toEqual([]);
    // MySQL copies the table for these.
    expect(codes(run(ops, mysqlBase))).toEqual(["TYPE_REWRITE", "TYPE_REWRITE", "TYPE_REWRITE"]);
  });

  it("classifies conversions", () => {
    expect(classifyTypeChange({ kind: "int" }, { kind: "int" }, "postgres").kind).toBe("none");
    expect(classifyTypeChange({ kind: "uuid" }, { kind: "text" }, "postgres").kind).toBe("rewrite");
    expect(classifyTypeChange({ kind: "text" }, { kind: "string", length: 10 }, "postgres").kind).toBe("narrowing");
    expect(classifyTypeChange({ kind: "timestamp", withTimezone: true }, { kind: "date" }, "postgres").kind).toBe(
      "narrowing",
    );
  });

  it("flags a type change on a column other tables reference", () => {
    const fs = run([
      { op: "changeColumn", table: "order_items", column: "order_id", set: { type: { kind: "string", length: 36 } } },
      { op: "changeColumn", table: "orders", column: "id", set: { type: { kind: "string", length: 36 } } },
    ]);
    const ref = find(fs, "REFERENCED_BY_OTHER_TABLES")!;
    expect(ref.columns).toEqual(["orders.id"]);
    expect(ref.tables).toContain("order_items");
  });

  it("flags a dropped column that other tables reference", () => {
    const withCode = after([
      {
        op: "addColumn",
        table: "products",
        column: { name: "code", type: { kind: "string", length: 20 }, unique: true, nullable: true },
      },
      {
        op: "addColumn",
        table: "order_items",
        column: { name: "product_code", type: { kind: "string", length: 20 }, nullable: true },
      },
      {
        op: "addRelation",
        name: "fk_code",
        from: { table: "order_items", columns: ["product_code"] },
        to: { table: "products", columns: ["code"] },
      },
    ]);
    const fs = run(
      [
        { op: "dropRelation", name: "fk_code" },
        { op: "dropColumn", table: "products", column: "code" },
      ],
      withCode,
    );
    expect(find(fs, "REFERENCED_BY_OTHER_TABLES")!.columns).toEqual(["products.code"]);
  });
});

describe("safety: enums", () => {
  it("flags removing a value that a column uses", () => {
    const fs = run([{ op: "changeEnum", enum: "order_status", removeValues: ["cancelled"] }]);
    const f = find(fs, "ENUM_VALUE_REMOVED")!;
    expect(f).toMatchObject({ severity: "danger", columns: ["orders.status"] });
    expect(f.saferAlternative).toMatch(/UPDATE rows/);
  });

  it("only warns when no column uses the enum", () => {
    const withUnused = after([{ op: "addEnum", name: "mood", values: ["happy", "sad"] }]);
    const fs = run([{ op: "changeEnum", enum: "mood", removeValues: ["sad"] }], withUnused);
    expect(find(fs, "ENUM_VALUE_REMOVED")!.severity).toBe("warning");
  });

  it("notes added values on Postgres only", () => {
    const op: Op = { op: "changeEnum", enum: "order_status", addValues: ["refunded"] };
    expect(run([op])).toMatchObject([{ code: "ENUM_VALUE_ADDED", severity: "info" }]);
    expect(codes(run([op], mysqlBase))).not.toContain("ENUM_VALUE_ADDED");
  });

  it("flags converting to an enum as danger and from an enum to text as a warning", () => {
    const toText = run([
      { op: "changeColumn", table: "orders", column: "status", set: { type: { kind: "string", length: 32 } } },
    ]);
    expect(find(toText, "ENUM_CONVERSION")!.severity).toBe("warning");
    const toEnum = run([
      { op: "changeColumn", table: "users", column: "full_name", set: { type: { kind: "enum", enum: "order_status" } } },
    ]);
    expect(find(toEnum, "ENUM_CONVERSION")!.severity).toBe("danger");
  });
});

describe("safety: constraints and indexes", () => {
  const withOwner = after([
    { op: "addColumn", table: "products", column: { name: "owner_id", type: { kind: "uuid" }, nullable: true } },
  ]);
  const fk: Op = {
    op: "addRelation",
    from: { table: "products", columns: ["owner_id"] },
    to: { table: "users" },
    onDelete: "setNull",
  };

  it("flags a foreign key added over existing data, with the NOT VALID pattern", () => {
    const f = find(run([fk], withOwner), "ADD_FOREIGN_KEY")!;
    expect(f.tables).toEqual(["products", "users"]);
    expect(f.saferAlternative).toMatch(/NOT VALID/);
    const my = find(run([fk], { ...withOwner, dialect: "mysql" }), "ADD_FOREIGN_KEY")!;
    expect(my.whyItMatters).toMatch(/foreign_key_checks/);
  });

  it("does not flag a foreign key on a column added in the same migration", () => {
    const fs = run([
      { op: "addColumn", table: "products", column: { name: "owner_id", type: { kind: "uuid" }, nullable: true } },
      fk,
    ]);
    expect(codes(fs)).not.toContain("ADD_FOREIGN_KEY");
  });

  it("flags unique constraints on existing data", () => {
    const col = run([{ op: "changeColumn", table: "users", column: "full_name", set: { unique: true } }]);
    expect(codes(col)).toEqual(["ADD_UNIQUE"]);
    const idx = find(run([{ op: "addIndex", table: "products", columns: ["name"], unique: true }]), "ADD_UNIQUE")!;
    expect(idx.saferAlternative).toMatch(/CONCURRENTLY/);
  });

  it("flags CREATE INDEX without CONCURRENTLY on existing Postgres tables only", () => {
    const op: Op = { op: "addIndex", table: "orders", columns: ["created_at"] };
    const f = find(run([op]), "INDEX_WITHOUT_CONCURRENTLY")!;
    expect(f.saferAlternative).toMatch(/CREATE INDEX CONCURRENTLY .* outside a transaction/);
    expect(run([op], mysqlBase)).toEqual([]);
  });
});

describe("safety: row counts", () => {
  const notNull: Op = { op: "addColumn", table: "users", column: { name: "age", type: { kind: "int" }, nullable: false } };
  const index: Op = { op: "addIndex", table: "orders", columns: ["created_at"] };
  const indexFinding = (opts: SafetyOptions) => find(run([index], base, opts), "INDEX_WITHOUT_CONCURRENTLY")!;

  it("downgrades data-loss findings on empty tables", () => {
    const f = find(run([notNull], base, { rowCounts: { USERS: 0 } }), "ADD_NOT_NULL_WITHOUT_DEFAULT")!;
    expect(f).toMatchObject({ severity: "info", rows: 0 });
  });

  it("escalates lock findings on large tables", () => {
    const big = indexFinding({ rowCounts: { orders: 5_000_000 } });
    expect(big).toMatchObject({ severity: "danger", rows: 5_000_000 });
    expect(big.message).toMatch(/5,000,000 rows/);
    expect(indexFinding({ rowCounts: { orders: 10 } }).severity).toBe("warning");
    expect(indexFinding({ rowCounts: { orders: 200 }, largeTableRows: 100 }).severity).toBe("danger");
  });

  it("lists dangers first", () => {
    const fs = run([index, { op: "dropColumn", table: "users", column: "full_name" }]);
    expect(fs.map((f) => f.severity)).toEqual(["danger", "warning"]);
  });
});

describe("safety: output", () => {
  it("writes findings as SQL comments at the top of the migration", () => {
    const m = generateMigration(base, after([{ op: "dropColumn", table: "users", column: "full_name" }]));
    expect(m.findings).toHaveLength(1);
    const head = m.sql.slice(0, m.sql.indexOf("BEGIN;"));
    expect(head).toMatch(/-- Safety check: 1 danger/);
    expect(head).toMatch(/-- \[DANGER\] DROP_COLUMN: Drops column users.full_name/);
    expect(head).toMatch(/--\s+Safer: Expand and contract/);
  });

  it("passes row counts through generateMigration and adds nothing for empty migrations", () => {
    const m = generateMigration(base, after([{ op: "addIndex", table: "orders", columns: ["created_at"] }]), {
      rowCounts: { orders: 2_000_000 },
    });
    expect(m.findings[0]!.severity).toBe("danger");
    expect(generateMigration(base, base).findings).toEqual([]);
  });

  it("renders Markdown, and keeps every SQL comment on one line", () => {
    expect(findingsToMarkdown([])).toMatch(/no risky steps/);
    const fs = run([{ op: "dropColumn", table: "users", column: "full_name" }]);
    expect(findingsToMarkdown(fs)).toMatch(/🔴 danger `DROP_COLUMN`/);
    const injected = [{ ...fs[0]!, message: "line one\nDROP TABLE users;" }];
    expect(findingsToSqlComments(injected).every((l) => l.startsWith("--"))).toBe(true);
  });
});
