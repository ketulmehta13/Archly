import { applyOps } from "@/core/ops/apply";
import type { Op } from "@/core/ops/types";
import { sequentialIds } from "@/core/schema/ids";
import { emptySchema } from "@/core/schema/types";
import type { Schema } from "@/core/schema/types";

/**
 * A small e-commerce schema for the try-it-now editor. Built through
 * applyOps with deterministic ids, so server and client render identically.
 */
const STARTER_OPS: Op[] = [
  {
    op: "addTable",
    name: "users",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "email", type: { kind: "string", length: 255 }, unique: true },
      { name: "full_name", type: { kind: "string", length: 120 }, nullable: true },
      { name: "created_at", type: { kind: "timestamp", withTimezone: true }, default: { kind: "now" } },
    ],
  },
  {
    op: "addTable",
    name: "products",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "sku", type: { kind: "string", length: 64 }, unique: true },
      { name: "name", type: { kind: "string", length: 200 } },
      { name: "price", type: { kind: "decimal", precision: 10, scale: 2 } },
      { name: "stock", type: { kind: "int" }, default: { kind: "literal", value: 0 } },
    ],
  },
  { op: "addEnum", name: "order_status", values: ["pending", "paid", "shipped", "cancelled"] },
  {
    op: "addTable",
    name: "orders",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "user_id", type: { kind: "uuid" } },
      { name: "status", type: { kind: "enum", enum: "order_status" }, default: { kind: "literal", value: "pending" } },
      { name: "total", type: { kind: "decimal", precision: 12, scale: 2 } },
      { name: "created_at", type: { kind: "timestamp", withTimezone: true }, default: { kind: "now" } },
    ],
  },
  {
    op: "addTable",
    name: "order_items",
    columns: [
      { name: "order_id", type: { kind: "uuid" } },
      { name: "product_id", type: { kind: "uuid" } },
      { name: "quantity", type: { kind: "int" }, default: { kind: "literal", value: 1 } },
      { name: "unit_price", type: { kind: "decimal", precision: 10, scale: 2 } },
    ],
    primaryKey: ["order_id", "product_id"],
  },
  { op: "addRelation", from: { table: "orders", columns: ["user_id"] }, to: { table: "users" }, onDelete: "cascade" },
  { op: "addRelation", from: { table: "order_items", columns: ["order_id"] }, to: { table: "orders" }, onDelete: "cascade" },
  { op: "addRelation", from: { table: "order_items", columns: ["product_id"] }, to: { table: "products" }, onDelete: "restrict" },
  { op: "addIndex", table: "orders", columns: ["user_id"] },
  { op: "addIndex", table: "order_items", columns: ["product_id"] },
];

export function starterSchema(): Schema {
  const r = applyOps(emptySchema("postgres"), STARTER_OPS, { newId: sequentialIds() });
  if (!r.ok) throw new Error("starter schema is invalid");
  return r.schema;
}
