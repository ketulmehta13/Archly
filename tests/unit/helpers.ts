import { expect } from "vitest";
import { applyOps, applyOpsDetailed } from "@/core/ops/apply";
import type { ApplyResult } from "@/core/ops/apply";
import type { Op } from "@/core/ops/types";
import { sequentialIds } from "@/core/schema/ids";
import { emptySchema } from "@/core/schema/types";
import type { Dialect, Schema, Table } from "@/core/schema/types";

/** Builds a schema from ops; throws if any op is invalid. */
export function build(ops: Op[], dialect: Dialect = "postgres"): Schema {
  const r = applyOps(emptySchema(dialect), ops, { newId: sequentialIds() });
  if (!r.ok) throw new Error(`fixture invalid: ${JSON.stringify(r.errors, null, 2)}`);
  return r.schema;
}

/**
 * One shared generator, so ids stay unique when tests chain apply() calls
 * (a fresh generator per call would hand out col_1000 twice).
 */
const testIds = sequentialIds(1000);

/** Applies ops with deterministic ids that cannot collide with fixture ids. */
export function apply(schema: Schema, ops: Op[]): ApplyResult {
  return applyOps(schema, ops, { newId: testIds });
}

export function detailed(schema: Schema, ops: Op[]) {
  return applyOpsDetailed(schema, ops, { newId: testIds });
}

export function expectOk(r: ApplyResult): Schema {
  if (!r.ok) expect.fail(`expected ok, got errors:\n${JSON.stringify(r.errors, null, 2)}`);
  return r.schema;
}

export function expectError(r: ApplyResult, code: string, opIndex?: number) {
  if (r.ok) expect.fail(`expected error ${code}, but ops applied cleanly`);
  const match = r.errors.find((e) => e.code === code && (opIndex === undefined || e.opIndex === opIndex));
  if (!match)
    expect.fail(
      `expected ${code}${opIndex !== undefined ? ` at op ${opIndex}` : ""}, got:\n${JSON.stringify(r.errors, null, 2)}`,
    );
  return match;
}

export function table(schema: Schema, name: string): Table {
  const t = schema.tables.find((t) => t.name === name);
  if (!t) throw new Error(`no table ${name}`);
  return t;
}

export function column(schema: Schema, tableName: string, columnName: string) {
  const c = table(schema, tableName).columns.find((c) => c.name === columnName);
  if (!c) throw new Error(`no column ${tableName}.${columnName}`);
  return c;
}

export const usersOp: Op = {
  op: "addTable",
  name: "users",
  columns: [
    { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
    { name: "email", type: { kind: "string", length: 255 }, unique: true },
    { name: "name", type: { kind: "string", length: 120 }, nullable: true },
    { name: "created_at", type: { kind: "timestamp", withTimezone: true }, default: { kind: "now" } },
  ],
};

/** users ←(fk_orders_user_id)— orders, plus an order_status enum. */
export function shopSchema(): Schema {
  return build([
    usersOp,
    { op: "addEnum", name: "order_status", values: ["pending", "paid", "shipped"] },
    {
      op: "addTable",
      name: "orders",
      columns: [
        { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
        { name: "user_id", type: { kind: "uuid" } },
        {
          name: "status",
          type: { kind: "enum", enum: "order_status" },
          default: { kind: "literal", value: "pending" },
        },
        { name: "total", type: { kind: "decimal", precision: 10, scale: 2 } },
      ],
    },
    {
      op: "addRelation",
      from: { table: "orders", columns: ["user_id"] },
      to: { table: "users" },
      onDelete: "cascade",
    },
    { op: "addIndex", table: "orders", columns: ["user_id"] },
  ]);
}
