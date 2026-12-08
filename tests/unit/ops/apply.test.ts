import { describe, expect, it } from "vitest";
import { applyOps, expandOps } from "@/core/ops/apply";
import type { Op } from "@/core/ops/types";
import { sequentialIds } from "@/core/schema/ids";
import { emptySchema } from "@/core/schema/types";
import type { Schema } from "@/core/schema/types";
import { deepFreeze } from "@/core/util";
import {
  apply,
  build,
  column,
  detailed,
  expectError,
  expectOk,
  shopSchema,
  table,
  usersOp,
} from "../helpers";

describe("applyOps: purity & structural sharing", () => {
  it("never mutates its input", () => {
    const base = deepFreeze(shopSchema());
    const r = apply(base, [
      { op: "addColumn", table: "users", column: { name: "age", type: { kind: "int" }, nullable: true } },
      { op: "renameTable", table: "orders", to: "purchases" },
      { op: "changeEnum", enum: "order_status", addValues: ["cancelled"] },
    ]);
    expectOk(r);
  });

  it("keeps untouched entities reference-identical", () => {
    const base = shopSchema();
    const next = expectOk(
      apply(base, [
        { op: "addColumn", table: "users", column: { name: "age", type: { kind: "int" }, nullable: true } },
      ]),
    );
    expect(table(next, "orders")).toBe(table(base, "orders"));
    expect(next.relations).toBe(base.relations);
    expect(next.enums).toBe(base.enums);
    expect(column(next, "users", "email")).toBe(column(base, "users", "email"));
  });

  it("returns the identical schema for an empty batch", () => {
    const base = shopSchema();
    expect(expectOk(apply(base, []))).toBe(base);
  });

  it("is deterministic for a given IdGen", () => {
    const ops: Op[] = [usersOp, { op: "addEnum", name: "role", values: ["admin", "member"] }];
    const a = applyOps(emptySchema("postgres"), ops, { newId: sequentialIds() });
    const b = applyOps(emptySchema("postgres"), ops, { newId: sequentialIds() });
    expect(a).toEqual(b);
  });

  it("skips a failing op but keeps validating later ops, reporting all errors", () => {
    const r = apply(shopSchema(), [
      { op: "addColumn", table: "nope", column: { name: "x", type: { kind: "int" } } },
      { op: "addColumn", table: "users", column: { name: "age", type: { kind: "int" }, nullable: true } },
      { op: "dropColumn", table: "users", column: "missing" },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => [e.opIndex, e.code])).toEqual([
      [0, "TABLE_NOT_FOUND"],
      [2, "COLUMN_NOT_FOUND"],
    ]);
    expect(r.outcomes.map((o) => o.status)).toEqual(["failed", "applied", "failed"]);
    expect(r.errors[0]!.path).toBe("ops[0].table");
  });

  it("ignores integrity issues that pre-date the batch", () => {
    const base = shopSchema();
    const broken: Schema = {
      ...base,
      tables: base.tables.map((t) =>
        t.name === "users"
          ? { ...t, columns: t.columns.map((c) => (c.name === "id" ? { ...c, nullable: true } : c)) }
          : t,
      ),
    };
    expectOk(apply(broken, [{ op: "addEnum", name: "role", values: ["a"] }]));
  });
});

describe("addTable", () => {
  it("creates a table and infers the primary key from an 'id' column", () => {
    const s = build([usersOp]);
    const t = table(s, "users");
    expect(t.columns.map((c) => c.name)).toEqual(["id", "email", "name", "created_at"]);
    expect(t.primaryKey).toEqual([column(s, "users", "id").id]);
    expect(column(s, "users", "email").nullable).toBe(false);
  });

  it("supports explicit composite primary keys", () => {
    const s = build([
      {
        op: "addTable",
        name: "memberships",
        columns: [
          { name: "org_id", type: { kind: "int" } },
          { name: "user_id", type: { kind: "int" } },
        ],
        primaryKey: ["org_id", "user_id"],
      },
    ]);
    expect(table(s, "memberships").primaryKey).toHaveLength(2);
  });

  it("warns when there is no primary key", () => {
    const r = apply(emptySchema("postgres"), [
      { op: "addTable", name: "logs", columns: [{ name: "line", type: { kind: "text" } }] },
    ]);
    expect(r.warnings.map((w) => w.code)).toContain("NO_PRIMARY_KEY");
  });

  it("rejects names already used by a table or enum (case-insensitive)", () => {
    const base = shopSchema();
    expectError(apply(base, [{ ...usersOp, name: "USERS" } as Op]), "NAME_TAKEN");
    expectError(apply(base, [{ ...usersOp, name: "order_status" } as Op]), "NAME_TAKEN");
  });

  it("rejects invalid identifiers and duplicate columns", () => {
    const base = emptySchema("postgres");
    expectError(
      apply(base, [{ op: "addTable", name: "my table", columns: [{ name: "id", type: { kind: "int" } }] }]),
      "INVALID_NAME",
    );
    const dup = expectError(
      apply(base, [
        {
          op: "addTable",
          name: "t",
          columns: [
            { name: "id", type: { kind: "int" } },
            { name: "ID", type: { kind: "int" } },
          ],
        },
      ]),
      "DUPLICATE_COLUMN",
    );
    expect(dup.path).toBe("ops[0].columns[1].name");
  });

  it("rejects a primary key naming a column that is not in the table", () => {
    const e = expectError(
      apply(emptySchema("postgres"), [
        { op: "addTable", name: "t", columns: [{ name: "code", type: { kind: "int" } }], primaryKey: ["cod"] },
      ]),
      "COLUMN_NOT_FOUND",
    );
    expect(e.message).toContain("Did you mean 'code'?");
  });

  it("warns about reserved words", () => {
    const r = apply(emptySchema("postgres"), [
      { op: "addTable", name: "user", columns: [{ name: "id", type: { kind: "int" } }] },
    ]);
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain("RESERVED_WORD");
  });

  it("resolves enum column types by name and rejects unknown enums", () => {
    const s = shopSchema();
    expect(column(s, "orders", "status").type).toEqual({ kind: "enum", enumId: s.enums[0]!.id });
    expectError(
      apply(s, [
        { op: "addTable", name: "t", columns: [{ name: "id", type: { kind: "enum", enum: "mood" } }] },
      ]),
      "ENUM_NOT_FOUND",
    );
  });

  it("rejects a nullable primary key (deferred check)", () => {
    expectError(
      apply(emptySchema("postgres"), [
        { op: "addTable", name: "t", columns: [{ name: "id", type: { kind: "int" }, nullable: true }] },
      ]),
      "NULLABLE_PRIMARY_KEY",
      0,
    );
  });

  describe("dialect rules", () => {
    const tz: Op = {
      op: "addTable",
      name: "events",
      columns: [
        { name: "id", type: { kind: "int" }, default: { kind: "autoincrement" } },
        { name: "at", type: { kind: "timestamp", withTimezone: true } },
      ],
    };

    it("allows timestamptz in Postgres but not MySQL", () => {
      expectOk(apply(emptySchema("postgres"), [tz]));
      expectError(apply(emptySchema("mysql"), [tz]), "UNSUPPORTED_TYPE");
    });

    it("rejects unique text columns in MySQL", () => {
      const op: Op = {
        op: "addTable",
        name: "t",
        columns: [
          { name: "id", type: { kind: "int" } },
          { name: "body", type: { kind: "text" }, unique: true },
        ],
      };
      expectOk(apply(emptySchema("postgres"), [op]));
      expectError(apply(emptySchema("mysql"), [op]), "NOT_INDEXABLE");
    });

    it("enforces dialect limits on varchar and decimal", () => {
      const op = (len: number, precision: number): Op => ({
        op: "addTable",
        name: "t",
        columns: [
          { name: "id", type: { kind: "int" } },
          { name: "s", type: { kind: "string", length: len } },
          { name: "d", type: { kind: "decimal", precision, scale: 2 } },
        ],
      });
      expectOk(apply(emptySchema("postgres"), [op(100_000, 100)]));
      expectError(apply(emptySchema("mysql"), [op(100_000, 10)]), "UNSUPPORTED_TYPE");
      expectError(apply(emptySchema("mysql"), [op(100, 100)]), "UNSUPPORTED_TYPE");
    });

    it("rejects literal defaults on MySQL text columns", () => {
      const op: Op = {
        op: "addTable",
        name: "t",
        columns: [
          { name: "id", type: { kind: "int" } },
          { name: "bio", type: { kind: "text" }, default: { kind: "literal", value: "hi" } },
        ],
      };
      expectOk(apply(emptySchema("postgres"), [op]));
      expectError(apply(emptySchema("mysql"), [op]), "INVALID_DEFAULT");
    });
  });

  describe("defaults", () => {
    const withCol = (spec: Record<string, unknown>): Op =>
      ({
        op: "addTable",
        name: "t",
        columns: [{ name: "id", type: { kind: "int" } }, { name: "c", ...spec }],
      }) as Op;

    it.each([
      ["autoincrement on uuid", { type: { kind: "uuid" }, default: { kind: "autoincrement" } }],
      ["now on int", { type: { kind: "int" }, default: { kind: "now" } }],
      ["uuid on int", { type: { kind: "int" }, default: { kind: "uuid" } }],
      ["string literal on int", { type: { kind: "int" }, default: { kind: "literal", value: "1" } }],
      ["fraction on int", { type: { kind: "int" }, default: { kind: "literal", value: 1.5 } }],
      ["number on boolean", { type: { kind: "boolean" }, default: { kind: "literal", value: 0 } }],
      ["null on NOT NULL", { type: { kind: "int" }, default: { kind: "literal", value: null } }],
      ["too long for varchar", { type: { kind: "string", length: 2 }, default: { kind: "literal", value: "abc" } }],
    ])("rejects %s", (_label, spec) => {
      expectError(apply(emptySchema("postgres"), [withCol(spec)]), "INVALID_DEFAULT");
    });

    it.each([
      ["now on timestamp", { type: { kind: "timestamp", withTimezone: false }, default: { kind: "now" } }],
      ["uuid on string(36)", { type: { kind: "string", length: 36 }, default: { kind: "uuid" } }],
      ["decimal literal", { type: { kind: "decimal", precision: 5, scale: 2 }, default: { kind: "literal", value: 1.5 } }],
      ["boolean literal", { type: { kind: "boolean" }, default: { kind: "literal", value: false } }],
      ["null on nullable", { type: { kind: "int" }, nullable: true, default: { kind: "literal", value: null } }],
    ])("accepts %s", (_label, spec) => {
      expectOk(apply(emptySchema("postgres"), [withCol(spec)]));
    });

    it("rejects an enum default outside the enum's values", () => {
      expectError(
        apply(shopSchema(), [
          {
            op: "addColumn",
            table: "users",
            column: {
              name: "s",
              type: { kind: "enum", enum: "order_status" },
              default: { kind: "literal", value: "lost" },
            },
          },
        ]),
        "INVALID_DEFAULT",
      );
    });

    it("requires MySQL autoincrement columns to be keyed", () => {
      const op: Op = {
        op: "addTable",
        name: "t",
        columns: [
          { name: "code", type: { kind: "string", length: 10 } },
          { name: "seq", type: { kind: "int" }, default: { kind: "autoincrement" } },
        ],
        primaryKey: ["code"],
      };
      expectOk(apply(emptySchema("postgres"), [op]));
      expectError(apply(emptySchema("mysql"), [op]), "INVALID_DEFAULT");
    });
  });
});

describe("dropTable", () => {
  it("refuses to drop a table other tables reference, naming the relations", () => {
    const e = expectError(apply(shopSchema(), [{ op: "dropTable", table: "users" }]), "RELATION_DEPENDENCY");
    expect(e.message).toContain("fk_orders_user_id");
  });

  it("succeeds once the referencing relation is dropped first", () => {
    const s = expectOk(
      apply(shopSchema(), [
        { op: "dropRelation", name: "fk_orders_user_id" },
        { op: "dropTable", table: "users" },
      ]),
    );
    expect(s.tables.map((t) => t.name)).toEqual(["orders"]);
  });

  it("drops the table's own foreign keys with a warning", () => {
    const r = apply(shopSchema(), [{ op: "dropTable", table: "orders" }]);
    expect(expectOk(r).relations).toEqual([]);
    expect(r.warnings.map((w) => w.code)).toContain("RELATIONS_DROPPED");
  });

  it("allows dropping a self-referencing table", () => {
    const s = build([
      {
        op: "addTable",
        name: "categories",
        columns: [
          { name: "id", type: { kind: "int" } },
          { name: "parent_id", type: { kind: "int" }, nullable: true },
        ],
      },
      { op: "addRelation", from: { table: "categories", columns: ["parent_id"] }, to: { table: "categories" } },
    ]);
    expect(expectOk(apply(s, [{ op: "dropTable", table: "categories" }])).relations).toEqual([]);
  });

  it("suggests the closest table name", () => {
    const e = expectError(apply(shopSchema(), [{ op: "dropTable", table: "order" }]), "TABLE_NOT_FOUND");
    expect(e.message).toContain("Did you mean 'orders'?");
  });
});

describe("renameTable", () => {
  it("keeps the id, so relations stay attached", () => {
    const base = shopSchema();
    const s = expectOk(apply(base, [{ op: "renameTable", table: "users", to: "accounts" }]));
    expect(table(s, "accounts").id).toBe(table(base, "users").id);
    expect(s.relations[0]!.to.tableId).toBe(table(s, "accounts").id);
  });

  it("rejects a name that is taken but allows a case-only rename", () => {
    expectError(apply(shopSchema(), [{ op: "renameTable", table: "users", to: "orders" }]), "NAME_TAKEN");
    expectOk(apply(shopSchema(), [{ op: "renameTable", table: "users", to: "Users" }]));
  });
});

describe("addColumn", () => {
  it("appends, or inserts after a given column", () => {
    const s = expectOk(
      apply(shopSchema(), [
        { op: "addColumn", table: "users", column: { name: "z", type: { kind: "int" }, nullable: true } },
        {
          op: "addColumn",
          table: "users",
          column: { name: "a", type: { kind: "int" }, nullable: true },
          after: "id",
        },
      ]),
    );
    expect(table(s, "users").columns.map((c) => c.name)).toEqual([
      "id",
      "a",
      "email",
      "name",
      "created_at",
      "z",
    ]);
  });

  it("rejects duplicates and a missing 'after' column", () => {
    expectError(
      apply(shopSchema(), [
        { op: "addColumn", table: "users", column: { name: "Email", type: { kind: "text" } } },
      ]),
      "DUPLICATE_COLUMN",
    );
    expectError(
      apply(shopSchema(), [
        { op: "addColumn", table: "users", column: { name: "x", type: { kind: "text" } }, after: "nope" },
      ]),
      "COLUMN_NOT_FOUND",
    );
  });

  it("warns on NOT NULL without default for existing tables only", () => {
    const add: Op = { op: "addColumn", table: "users", column: { name: "phone", type: { kind: "text" } } };
    expect(apply(shopSchema(), [add]).warnings.map((w) => w.code)).toContain("NOT_NULL_WITHOUT_DEFAULT");

    const sameBatch = apply(emptySchema("postgres"), [usersOp, add]);
    expect(sameBatch.warnings.map((w) => w.code)).not.toContain("NOT_NULL_WITHOUT_DEFAULT");

    const withDefault = apply(shopSchema(), [
      {
        op: "addColumn",
        table: "users",
        column: { name: "active", type: { kind: "boolean" }, default: { kind: "literal", value: true } },
      },
    ]);
    expect(withDefault.warnings).toEqual([]);
  });
});

describe("dropColumn", () => {
  it("refuses to drop the last column, a key column or an FK column", () => {
    const single = build([{ op: "addTable", name: "t", columns: [{ name: "x", type: { kind: "int" } }] }]);
    expectError(apply(single, [{ op: "dropColumn", table: "t", column: "x" }]), "LAST_COLUMN");
    expectError(
      apply(shopSchema(), [{ op: "dropColumn", table: "users", column: "id" }]),
      "PRIMARY_KEY_DEPENDENCY",
    );
    expectError(
      apply(shopSchema(), [{ op: "dropColumn", table: "orders", column: "user_id" }]),
      "RELATION_DEPENDENCY",
    );
  });

  it("drops indexes that contain the column, with a warning", () => {
    const base = expectOk(
      apply(shopSchema(), [{ op: "addIndex", table: "orders", columns: ["status", "total"] }]),
    );
    const r = apply(base, [{ op: "dropColumn", table: "orders", column: "total" }]);
    expect(table(expectOk(r), "orders").indexes.map((i) => i.name)).toEqual(["idx_orders_user_id"]);
    expect(r.warnings.map((w) => w.code)).toContain("INDEXES_DROPPED");
  });

  it("can drop an FK column after dropping its relation in the same batch", () => {
    expectOk(
      apply(shopSchema(), [
        { op: "dropRelation", name: "fk_orders_user_id" },
        { op: "dropColumn", table: "orders", column: "user_id" },
      ]),
    );
  });
});

describe("renameColumn", () => {
  it("renames in place, keeping the id", () => {
    const base = shopSchema();
    const s = expectOk(
      apply(base, [{ op: "renameColumn", table: "users", column: "name", to: "full_name" }]),
    );
    expect(column(s, "users", "full_name").id).toBe(column(base, "users", "name").id);
  });

  it("rejects a conflicting name", () => {
    expectError(
      apply(shopSchema(), [{ op: "renameColumn", table: "users", column: "name", to: "email" }]),
      "DUPLICATE_COLUMN",
    );
  });
});

describe("changeColumn", () => {
  it("allows FK pairs to change type across ops in one batch (deferred check)", () => {
    const s = expectOk(
      apply(shopSchema(), [
        {
          op: "changeColumn",
          table: "users",
          column: "id",
          set: { type: { kind: "bigint" }, default: { kind: "autoincrement" } },
        },
        { op: "changeColumn", table: "orders", column: "user_id", set: { type: { kind: "bigint" } } },
      ]),
    );
    expect(column(s, "orders", "user_id").type).toEqual({ kind: "bigint" });
  });

  it("attributes an FK type mismatch to the op that caused it", () => {
    const r = apply(shopSchema(), [
      { op: "addColumn", table: "users", column: { name: "age", type: { kind: "int" }, nullable: true } },
      { op: "changeColumn", table: "orders", column: "user_id", set: { type: { kind: "bigint" } } },
    ]);
    const e = expectError(r, "FK_TYPE_MISMATCH", 1);
    expect(e.message).toContain("orders.user_id");
    expect(r.outcomes.map((o) => o.status)).toEqual(["applied", "invalid"]);
  });

  it("clears the default with null and warns on type changes", () => {
    const r = apply(shopSchema(), [
      { op: "changeColumn", table: "users", column: "created_at", set: { default: null, nullable: true } },
      { op: "changeColumn", table: "users", column: "name", set: { type: { kind: "text" } } },
    ]);
    expect(column(expectOk(r), "users", "created_at").default).toBeUndefined();
    expect(r.warnings.map((w) => w.code)).toEqual(["TYPE_CHANGE"]);
  });

  it("warns when making an existing column NOT NULL without a default", () => {
    const r = apply(shopSchema(), [
      { op: "changeColumn", table: "users", column: "name", set: { nullable: false } },
    ]);
    expect(r.warnings.map((w) => w.code)).toContain("NOT_NULL_WITHOUT_DEFAULT");
  });

  it("adds to the primary key (implying NOT NULL) and removes from it", () => {
    const base = build([
      {
        op: "addTable",
        name: "t",
        columns: [
          { name: "a", type: { kind: "int" } },
          { name: "b", type: { kind: "int" }, nullable: true },
        ],
        primaryKey: ["a"],
      },
    ]);
    const s = expectOk(apply(base, [{ op: "changeColumn", table: "t", column: "b", set: { primaryKey: true } }]));
    expect(table(s, "t").primaryKey).toHaveLength(2);
    expect(column(s, "t", "b").nullable).toBe(false);
    const s2 = expectOk(apply(s, [{ op: "changeColumn", table: "t", column: "a", set: { primaryKey: false } }]));
    expect(table(s2, "t").primaryKey).toEqual([column(s, "t", "b").id]);
  });

  it("rejects removing a key that a relation targets", () => {
    expectError(
      apply(shopSchema(), [{ op: "changeColumn", table: "users", column: "id", set: { primaryKey: false } }]),
      "FK_TARGET_NOT_UNIQUE",
    );
  });
});

describe("addRelation", () => {
  const withProfiles = () =>
    expectOk(
      apply(shopSchema(), [
        {
          op: "addTable",
          name: "profiles",
          columns: [
            { name: "id", type: { kind: "uuid" } },
            { name: "user_id", type: { kind: "uuid" } },
          ],
        },
      ]),
    );

  it("names the FK automatically and targets the primary key by default", () => {
    const s = shopSchema();
    expect(s.relations[0]).toMatchObject({
      name: "fk_orders_user_id",
      to: { tableId: table(s, "users").id, columnIds: [column(s, "users", "id").id] },
      onDelete: "cascade",
      onUpdate: "noAction",
    });
  });

  it("suffixes generated names on collision", () => {
    const s = expectOk(
      apply(withProfiles(), [
        {
          op: "addRelation",
          name: "fk_profiles_user_id",
          from: { table: "profiles", columns: ["id"] },
          to: { table: "users" },
        },
        { op: "addRelation", from: { table: "profiles", columns: ["user_id"] }, to: { table: "users" } },
      ]),
    );
    expect(s.relations.map((r) => r.name)).toEqual([
      "fk_orders_user_id",
      "fk_profiles_user_id",
      "fk_profiles_user_id_2",
    ]);
  });

  it("makes the FK unique for 1-1", () => {
    const s = expectOk(
      apply(withProfiles(), [
        {
          op: "addRelation",
          from: { table: "profiles", columns: ["user_id"] },
          to: { table: "users" },
          cardinality: "1-1",
        },
      ]),
    );
    expect(column(s, "profiles", "user_id").unique).toBe(true);
  });

  it("requires from.columns for non N-N relations", () => {
    expectError(
      apply(withProfiles(), [{ op: "addRelation", from: { table: "profiles" }, to: { table: "users" } }]),
      "MISSING_FIELD",
    );
  });

  it("rejects duplicates, taken names and column-count mismatches", () => {
    expectError(
      apply(shopSchema(), [
        { op: "addRelation", from: { table: "orders", columns: ["user_id"] }, to: { table: "users" } },
      ]),
      "DUPLICATE_RELATION",
    );
    expectError(
      apply(withProfiles(), [
        {
          op: "addRelation",
          name: "fk_orders_user_id",
          from: { table: "profiles", columns: ["user_id"] },
          to: { table: "users" },
        },
      ]),
      "NAME_TAKEN",
    );
    expectError(
      apply(withProfiles(), [
        { op: "addRelation", from: { table: "profiles", columns: ["user_id", "id"] }, to: { table: "users" } },
      ]),
      "COLUMN_COUNT_MISMATCH",
    );
  });

  it("validates FK types, target uniqueness and referential actions", () => {
    const base = withProfiles();
    expectError(
      apply(base, [{ op: "addRelation", from: { table: "orders", columns: ["total"] }, to: { table: "users" } }]),
      "FK_TYPE_MISMATCH",
    );
    expectError(
      apply(base, [
        {
          op: "addRelation",
          from: { table: "profiles", columns: ["user_id"] },
          to: { table: "orders", columns: ["user_id"] },
        },
      ]),
      "FK_TARGET_NOT_UNIQUE",
    );
    expectError(
      apply(base, [
        {
          op: "addRelation",
          from: { table: "profiles", columns: ["user_id"] },
          to: { table: "users" },
          onDelete: "setNull",
        },
      ]),
      "FK_ACTION_INVALID",
    );
  });

  it("allows a unique non-PK column as the target", () => {
    const s = expectOk(
      apply(shopSchema(), [
        {
          op: "addColumn",
          table: "orders",
          column: { name: "email", type: { kind: "string", length: 255 }, nullable: true },
        },
        {
          op: "addRelation",
          from: { table: "orders", columns: ["email"] },
          to: { table: "users", columns: ["email"] },
        },
      ]),
    );
    expect(s.relations).toHaveLength(2);
  });

  it("rejects setDefault in MySQL", () => {
    const mysql: Schema = { ...shopSchema(), dialect: "mysql" };
    const r = apply(mysql, [
      { op: "dropRelation", name: "fk_orders_user_id" },
      {
        op: "addRelation",
        from: { table: "orders", columns: ["user_id"] },
        to: { table: "users" },
        onDelete: "setDefault",
      },
    ]);
    expectError(r, "FK_ACTION_INVALID", 1);
  });

  it("requires a primary key on the target when to.columns is omitted", () => {
    const s = build([
      { op: "addTable", name: "a", columns: [{ name: "x", type: { kind: "int" } }] },
      { op: "addTable", name: "b", columns: [{ name: "x", type: { kind: "int" } }] },
    ]);
    expectError(
      apply(s, [{ op: "addRelation", from: { table: "a", columns: ["x"] }, to: { table: "b" } }]),
      "NO_PRIMARY_KEY",
    );
  });

  describe("N-N shorthand", () => {
    const blog = () =>
      build([
        {
          op: "addTable",
          name: "posts",
          columns: [{ name: "id", type: { kind: "bigint" }, default: { kind: "autoincrement" } }],
        },
        { op: "addTable", name: "tags", columns: [{ name: "id", type: { kind: "int" } }] },
      ]);
    const nn: Op = {
      op: "addRelation",
      from: { table: "posts" },
      to: { table: "tags" },
      cardinality: "N-N",
      through: "post_tags",
    };

    it("expands into a junction table with a composite key and cascading FKs", () => {
      const s = expectOk(apply(blog(), [nn]));
      const j = table(s, "post_tags");
      expect(j.columns.map((c) => [c.name, c.type.kind])).toEqual([
        ["post_id", "bigint"],
        ["tag_id", "int"],
      ]);
      expect(j.primaryKey).toHaveLength(2);
      expect(j.indexes.map((i) => i.name)).toEqual(["idx_post_tags_tag_id"]);
      expect(s.relations.map((r) => [r.name, r.onDelete])).toEqual([
        ["fk_post_tags_post_id", "cascade"],
        ["fk_post_tags_tag_id", "cascade"],
      ]);
    });

    it("exposes the expanded ops for review, and they replay identically", () => {
      const ops = expandOps(blog(), [nn]);
      expect(ops.map((o) => o.op)).toEqual(["addTable", "addRelation", "addRelation", "addIndex"]);
      const viaShorthand = applyOps(blog(), [nn], { newId: sequentialIds(500) });
      const viaExpanded = applyOps(blog(), ops, { newId: sequentialIds(500) });
      expect(viaExpanded.ok && viaShorthand.ok).toBe(true);
      if (viaExpanded.ok && viaShorthand.ok) expect(viaExpanded.schema).toEqual(viaShorthand.schema);
    });

    it("disambiguates self N-N column names", () => {
      const s = expectOk(
        apply(shopSchema(), [
          {
            op: "addRelation",
            from: { table: "users" },
            to: { table: "users" },
            cardinality: "N-N",
            through: "follows",
          },
        ]),
      );
      expect(table(s, "follows").columns.map((c) => c.name)).toEqual(["user_id", "related_user_id"]);
    });

    it("requires 'through' and fails atomically when the junction name is taken", () => {
      expectError(apply(blog(), [{ ...nn, through: undefined } as Op]), "MISSING_FIELD");
      const r = apply(blog(), [{ ...nn, through: "tags" } as Op]);
      expect(expectError(r, "NAME_TAKEN").path).toBe("ops[0].expanded[0].name");
      expect(r.outcomes[0]!.status).toBe("failed");
    });
  });
});

describe("dropRelation", () => {
  it("removes by name (case-insensitive) and errors with a suggestion", () => {
    expect(
      expectOk(apply(shopSchema(), [{ op: "dropRelation", name: "FK_ORDERS_USER_ID" }])).relations,
    ).toEqual([]);
    const e = expectError(
      apply(shopSchema(), [{ op: "dropRelation", name: "fk_order_user_id" }]),
      "RELATION_NOT_FOUND",
    );
    expect(e.message).toContain("fk_orders_user_id");
  });
});

describe("addIndex / dropIndex", () => {
  it("generates idx_/uq_ names", () => {
    const s = expectOk(
      apply(shopSchema(), [
        { op: "addIndex", table: "users", columns: ["name"] },
        { op: "addIndex", table: "orders", columns: ["user_id", "status"], unique: true },
      ]),
    );
    expect(table(s, "users").indexes[0]!.name).toBe("idx_users_name");
    expect(table(s, "orders").indexes[1]!.name).toBe("uq_orders_user_id_status");
  });

  it("rejects duplicates and taken names", () => {
    expectError(
      apply(shopSchema(), [{ op: "addIndex", table: "orders", columns: ["user_id"] }]),
      "DUPLICATE_INDEX",
    );
    expectError(
      apply(shopSchema(), [{ op: "addIndex", table: "users", columns: ["name"], name: "idx_orders_user_id" }]),
      "NAME_TAKEN",
    );
  });

  it("rejects indexing text in MySQL", () => {
    const s = build(
      [
        {
          op: "addTable",
          name: "t",
          columns: [
            { name: "id", type: { kind: "int" } },
            { name: "body", type: { kind: "text" } },
          ],
        },
      ],
      "mysql",
    );
    expectError(apply(s, [{ op: "addIndex", table: "t", columns: ["body"] }]), "NOT_INDEXABLE");
  });

  it("drops an index, but not one an FK depends on for uniqueness", () => {
    const dropped = expectOk(
      apply(shopSchema(), [{ op: "dropIndex", table: "orders", name: "idx_orders_user_id" }]),
    );
    expect(table(dropped, "orders").indexes).toEqual([]);

    const s = expectOk(
      apply(shopSchema(), [
        { op: "addColumn", table: "users", column: { name: "code", type: { kind: "int" }, nullable: true } },
        { op: "addIndex", table: "users", columns: ["code"], unique: true },
        {
          op: "addColumn",
          table: "orders",
          column: { name: "user_code", type: { kind: "int" }, nullable: true },
        },
        {
          op: "addRelation",
          from: { table: "orders", columns: ["user_code"] },
          to: { table: "users", columns: ["code"] },
        },
      ]),
    );
    expectError(
      apply(s, [{ op: "dropIndex", table: "users", name: "uq_users_code" }]),
      "FK_TARGET_NOT_UNIQUE",
      0,
    );
  });
});

describe("enums", () => {
  it("validates values on addEnum", () => {
    expectError(apply(shopSchema(), [{ op: "addEnum", name: "role", values: ["a", "a"] }]), "DUPLICATE_VALUE");
    expectError(apply(shopSchema(), [{ op: "addEnum", name: "role", values: ["in progress"] }]), "INVALID_NAME");
  });

  it("renames values and follows column defaults", () => {
    const s = expectOk(
      apply(shopSchema(), [
        {
          op: "changeEnum",
          enum: "order_status",
          renameValues: [{ from: "pending", to: "awaiting_payment" }],
          addValues: ["cancelled"],
        },
      ]),
    );
    expect(s.enums[0]!.values).toEqual(["awaiting_payment", "paid", "shipped", "cancelled"]);
    expect(column(s, "orders", "status").default).toEqual({ kind: "literal", value: "awaiting_payment" });
  });

  it("rejects removing a value still used as a default, attributed to that op", () => {
    expectError(
      apply(shopSchema(), [{ op: "changeEnum", enum: "order_status", removeValues: ["pending"] }]),
      "INVALID_DEFAULT",
      0,
    );
  });

  it("rejects removing every value, unknown values and empty changes", () => {
    expectError(
      apply(shopSchema(), [
        { op: "changeEnum", enum: "order_status", removeValues: ["paid", "shipped", "pending"] },
      ]),
      "EMPTY_ENUM",
    );
    expectError(
      apply(shopSchema(), [{ op: "changeEnum", enum: "order_status", removeValues: ["lost"] }]),
      "VALUE_NOT_FOUND",
    );
    expectError(apply(shopSchema(), [{ op: "changeEnum", enum: "order_status" }]), "MISSING_FIELD");
  });

  it("renames the enum while columns keep referencing it by id", () => {
    const s = expectOk(apply(shopSchema(), [{ op: "changeEnum", enum: "order_status", renameTo: "status" }]));
    expect(column(s, "orders", "status").type).toEqual({ kind: "enum", enumId: s.enums[0]!.id });
    expect(s.enums[0]!.name).toBe("status");
  });

  it("refuses to drop an enum in use, and drops an unused one", () => {
    const e = expectError(apply(shopSchema(), [{ op: "dropEnum", enum: "order_status" }]), "ENUM_IN_USE");
    expect(e.message).toContain("orders.status");
    const s = expectOk(
      apply(shopSchema(), [
        { op: "addEnum", name: "unused", values: ["x"] },
        { op: "dropEnum", enum: "unused" },
      ]),
    );
    expect(s.enums).toHaveLength(1);
  });
});

describe("applyOpsDetailed", () => {
  it("returns the partially-applied schema and per-op statuses for draft review", () => {
    const r = detailed(shopSchema(), [
      { op: "addTable", name: "payments", columns: [{ name: "id", type: { kind: "uuid" } }] },
      { op: "addColumn", table: "ghost", column: { name: "x", type: { kind: "int" } } },
    ]);
    expect(r.valid).toBe(false);
    expect(r.schema.tables.map((t) => t.name)).toContain("payments");
    expect(r.outcomes.map((o) => o.status)).toEqual(["applied", "failed"]);
  });
});
