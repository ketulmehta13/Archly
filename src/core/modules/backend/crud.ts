import { singularize } from "../../schema/naming";
import type { Column, ColumnType, Table } from "../../schema/types";
import type { CrudAction, Field, FieldType, HttpMethod } from "./schema";

/**
 * Deterministic CRUD generator: the list/get/create/update/delete endpoints
 * of a table, with request and response fields mapped from its columns. Used
 * by the `generateCrud` op (so the AI can ask for it compactly), the Backend
 * view and the consistency engine's "table has no endpoints" fix.
 */

export interface EndpointDraft {
  method: HttpMethod;
  path: string;
  summary: string;
  resource: string;
  request: Field[];
  response: Field[];
  tables: string[];
}

/** Column type → API field type. */
export function fieldTypeOf(type: ColumnType): FieldType {
  switch (type.kind) {
    case "uuid":
      return "id";
    case "smallint":
    case "int":
    case "bigint":
      return "integer";
    case "decimal":
    case "float":
    case "double":
      return "number";
    case "boolean":
      return "boolean";
    case "date":
      return "date";
    case "timestamp":
      return "datetime";
    case "json":
      return "object";
    case "binary":
      return "file";
    default:
      return "string";
  }
}

/** URL segment for a table: snake_case → kebab-case ("order_items" → "order-items"). */
export const resourcePath = (table: string) => table.toLowerCase().replace(/_/g, "-");

const generated = (t: Table, c: Column) =>
  (t.primaryKey.includes(c.id) && c.default !== undefined) ||
  c.default?.kind === "now" ||
  /^(created|updated|deleted)_at$/.test(c.name);

const field = (t: Table, c: Column, required: boolean): Field => ({
  name: c.name,
  type: fieldTypeOf(c.type),
  required,
  list: false,
  source: { tableId: t.id, columnId: c.id },
});

/** "a product", "an order item" */
const withArticle = (noun: string) => `${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`;

export const CRUD_LABEL: Record<CrudAction, string> = { create: "Create", read: "Read", update: "Update", delete: "Delete" };

export function crudEndpoints(
  table: Table,
  actions: readonly CrudAction[] = ["create", "read", "update", "delete"],
  basePath = "/api",
): EndpointDraft[] {
  const base = `${basePath.replace(/\/+$/, "")}/${resourcePath(table.name)}`;
  const one = singularize(table.name).replace(/_/g, " ");
  const many = table.name.replace(/_/g, " ");
  const pk = table.primaryKey.length === 1 ? table.columns.find((c) => c.id === table.primaryKey[0]) : undefined;
  const idParam = pk ? `:${pk.name}` : ":id";
  const response = table.columns.map((c) => field(table, c, !c.nullable));
  const writable = table.columns.filter((c) => !generated(table, c));
  const resource = table.name;
  const common = { resource, tables: [table.id] };
  const out: EndpointDraft[] = [];

  if (actions.includes("read")) {
    out.push({
      ...common,
      method: "GET",
      path: base,
      summary: `List ${many}`,
      request: [],
      response: response.map((f) => ({ ...f, list: true })),
    });
    out.push({ ...common, method: "GET", path: `${base}/${idParam}`, summary: `Get one ${one}`, request: [], response });
  }
  if (actions.includes("create"))
    out.push({
      ...common,
      method: "POST",
      path: base,
      summary: `Create ${withArticle(one)}`,
      request: writable.map((c) => field(table, c, !c.nullable && c.default === undefined)),
      response,
    });
  if (actions.includes("update"))
    out.push({
      ...common,
      method: "PATCH",
      path: `${base}/${idParam}`,
      summary: `Update ${withArticle(one)}`,
      request: writable.map((c) => field(table, c, false)),
      response,
    });
  if (actions.includes("delete"))
    out.push({ ...common, method: "DELETE", path: `${base}/${idParam}`, summary: `Delete ${withArticle(one)}`, request: [], response: [] });
  return out;
}

/** The CRUD action an endpoint performs, from its method and path shape. */
export function crudActionOf(method: HttpMethod): CrudAction {
  if (method === "GET") return "read";
  if (method === "POST") return "create";
  if (method === "DELETE") return "delete";
  return "update";
}
