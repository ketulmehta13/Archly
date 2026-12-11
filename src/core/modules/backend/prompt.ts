import { schemaToText } from "../../schema/describe";
import type { Spec } from "../../spec/types";
import {
  AUTH_STRATEGIES,
  CRUD_ACTIONS,
  endpointLabel,
  FIELD_TYPES,
  JOB_TRIGGERS,
  OAUTH_PROVIDERS,
  STACKS,
} from "./schema";

/** Prompt pieces for the Backend agent (see server/ai/module-draft). */

export const BACKEND_ROLE =
  "a senior backend engineer. You design the app's REST API: endpoints with request and response fields, auth, the role permission matrix, background jobs and environment variables";

const q = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join("|");

export const BACKEND_OP_REFERENCE = `Ops (endpoints are referenced as "METHOD /path"; tables, columns and roles by name):
  {"op":"setStack","stack":${q(STACKS)}}
  {"op":"setAuth","strategy"?:${q(AUTH_STRATEGIES)},"providers"?:[${q(OAUTH_PROVIDERS)}]}   oauth needs providers
  {"op":"generateCrud","table":<table>,"actions"?:[${q(CRUD_ACTIONS)}],"roles"?:[<role>],"basePath"?:"/api"}
      → list, get, create, update and delete endpoints with fields mapped from the table's columns; also grants the roles those actions
  {"op":"addEndpoint","method":"GET"|"POST"|"PUT"|"PATCH"|"DELETE","path":"/api/...","summary"?,"resource"?,"request"?:[Field],"response"?:[Field],"authRequired"?:bool,"roles"?:[<role>],"tables"?:[<table>]}
  {"op":"updateEndpoint","endpoint":"METHOD /path", ...any addEndpoint field, "method"?, "path"?}
  {"op":"removeEndpoint","endpoint":"METHOD /path"}
  {"op":"setPermission","role":<role>,"resource":<resource>,"actions":[${q(CRUD_ACTIONS)}]}   full set; [] removes access
  {"op":"addJob","name":string,"trigger":${q(JOB_TRIGGERS)},"schedule"?:string,"description"?,"tables"?:[<table>]}
      schedule: 5-field cron for "schedule" jobs ("0 2 * * *"), the event name for "event" jobs ("order.paid")
  {"op":"updateJob","job":<name>, ...}  {"op":"removeJob","job":<name>}
  {"op":"addEnvVar","name":"UPPER_SNAKE","description"?,"secret"?:bool}  {"op":"updateEnvVar","envVar":<name>,...}  {"op":"removeEnvVar","envVar":<name>}
  Field: {"name":string,"type"?:${q(FIELD_TYPES)},"required"?:bool,"list"?:bool,"from"?:"table.column"}   "from" maps a field to a column (type defaults to the column's)

Conventions:
  - Prefer generateCrud for plain table access; add custom endpoints for actions ("POST /api/orders/:id/cancel").
  - Paths are lowercase, plural resources, kebab-case, :params: /api/order-items/:id. "resource" groups endpoints and permissions (default: the first path word after /api).
  - authRequired defaults to true. Only public reads (catalogs, landing data) should be false. Writes always require auth.
  - roles on an endpoint restrict who may call it; leave empty for any signed-in user. Keep the permission matrix consistent with endpoint roles.
  - Use only tables, columns and roles that exist in the context below. You cannot change the database or the requirements.`;

export const BACKEND_EXAMPLE = `Example. Request: "customers place orders; only admins manage products; email a receipt when an order is paid". Response:
{"reply":"Added CRUD for products (admins only) and orders, a public product list, and a receipt job on order.paid.","ops":[
 {"op":"generateCrud","table":"products","actions":["create","update","delete"],"roles":["Admin"]},
 {"op":"addEndpoint","method":"GET","path":"/api/products","summary":"List products","authRequired":false,"tables":["products"],"response":[{"name":"id","from":"products.id","list":true},{"name":"name","from":"products.name","list":true},{"name":"price","from":"products.price","list":true}]},
 {"op":"generateCrud","table":"orders","actions":["create","read"],"roles":["Customer","Admin"]},
 {"op":"addEndpoint","method":"POST","path":"/api/orders/:id/cancel","summary":"Cancel an order","roles":["Customer"],"tables":["orders"]},
 {"op":"setPermission","role":"Admin","resource":"orders","actions":["read","update","delete"]},
 {"op":"addJob","name":"Send receipt","trigger":"event","schedule":"order.paid","description":"Email the customer a receipt.","tables":["orders"]},
 {"op":"addEnvVar","name":"SMTP_URL","description":"Mail server for receipts.","secret":true}]}`;

export function backendToText(spec: Spec): string {
  const b = spec.backend;
  const roleName = (id: string) => spec.requirements.roles.find((r) => r.id === id)?.name ?? "?";
  const tableName = (id: string) => spec.database.tables.find((t) => t.id === id)?.name ?? "(deleted)";
  const lines = [
    `Stack: ${b.stack}. Auth: ${b.auth.strategy}${b.auth.providers.length ? ` (${b.auth.providers.join(", ")})` : ""}.`,
    "Endpoints:",
  ];
  for (const e of b.endpoints)
    lines.push(
      `  - ${endpointLabel(e)}${e.summary ? `: ${e.summary}` : ""} [${e.authRequired ? "auth" : "public"}${
        e.roles.length ? `; roles ${e.roles.map(roleName).join(", ")}` : ""
      }${e.tables.length ? `; tables ${e.tables.map(tableName).join(", ")}` : ""}]`,
    );
  if (!b.endpoints.length) lines.push("  (none)");
  if (b.permissions.length) {
    lines.push("Permissions:");
    for (const p of b.permissions) lines.push(`  - ${roleName(p.roleId)} on ${p.resource}: ${p.actions.join(", ")}`);
  }
  if (b.jobs.length) {
    lines.push("Jobs:");
    for (const j of b.jobs) lines.push(`  - ${j.name} (${j.trigger}${j.schedule ? ` ${j.schedule}` : ""})`);
  }
  if (b.envVars.length) lines.push(`Env vars: ${b.envVars.map((v) => v.name).join(", ")}`);
  return lines.join("\n");
}

/** What the Backend agent sees: roles and features (read-only), the database (read-only) and the backend. */
export function backendContext(spec: Spec): string {
  const r = spec.requirements;
  const req = [
    r.appName ? `App: ${r.appName}${r.pitch ? ` (${r.pitch})` : ""}` : "",
    `Roles: ${r.roles.map((x) => x.name).join(", ") || "(none)"}`,
    `MVP features: ${r.features.filter((f) => f.priority === "mvp").map((f) => f.name).join(", ") || "(none)"}`,
  ]
    .filter(Boolean)
    .join("\n");
  return `Requirements (read-only):\n${req}\n\nDatabase (read-only):\n${schemaToText(spec.database)}\n\nCurrent backend:\n${backendToText(spec)}`;
}
