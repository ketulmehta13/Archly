import { describe, expect, it } from "vitest";
import { crudEndpoints } from "@/core/modules/backend/crud";
import { normalizePath } from "@/core/modules/backend/ops";
import { buildOpenApi, openApiYaml, toYaml } from "@/core/modules/backend/openapi";
import { validateBackend } from "@/core/modules/backend/validate";
import { MODULE_IDS } from "@/core/modules/common";
import { applySpecOps, opKindsOf } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { sequentialIds } from "@/core/schema/ids";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { mockModuleDraft } from "@/server/ai/mock-modules";
import { build } from "../helpers";

const ctx = () => ({ newId: sequentialIds(300) });

const db = build([
  {
    op: "addTable",
    name: "products",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "name", type: { kind: "string", length: 200 } },
      { name: "price", type: { kind: "decimal", precision: 10, scale: 2 } },
      { name: "created_at", type: { kind: "timestamp", withTimezone: true }, default: { kind: "now" } },
    ],
    primaryKey: ["id"],
  },
  {
    op: "addTable",
    name: "order_items",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "quantity", type: { kind: "int" } },
      { name: "note", type: { kind: "text" }, nullable: true },
    ],
    primaryKey: ["id"],
  },
]);

function apply(spec: Spec, ops: SpecOp[]): Spec {
  const r = applySpecOps(spec, ops, ctx());
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.code}: ${e.message}`).join("; "));
  return r.spec;
}

const withRoles = () =>
  apply(joinSpec(db, emptyExtras()), [
    { op: "addRole", name: "Admin" },
    { op: "addRole", name: "Customer" },
  ]);

describe("op registry", () => {
  it("never reuses an op name across modules", () => {
    const all = MODULE_IDS.flatMap((m) => opKindsOf(m));
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("CRUD generator", () => {
  it("maps columns to fields and skips generated columns in writes", () => {
    const eps = crudEndpoints(db.tables[0]!);
    expect(eps.map((e) => `${e.method} ${e.path}`)).toEqual([
      "GET /api/products",
      "GET /api/products/:id",
      "POST /api/products",
      "PATCH /api/products/:id",
      "DELETE /api/products/:id",
    ]);
    const create = eps.find((e) => e.method === "POST")!;
    expect(create.request.map((f) => [f.name, f.type, f.required])).toEqual([
      ["name", "string", true],
      ["price", "number", true],
    ]);
    expect(eps[0]!.response.every((f) => f.list)).toBe(true);
    expect(crudEndpoints(db.tables[1]!, ["read"])[0]!.path).toBe("/api/order-items");
  });
});

describe("backend ops", () => {
  it("generates CRUD, grants roles and skips endpoints that exist", () => {
    let s = apply(withRoles(), [{ op: "generateCrud", table: "products", roles: ["Admin"] }]);
    expect(s.backend.endpoints).toHaveLength(5);
    expect(s.backend.endpoints[0]!.tables).toEqual([db.tables[0]!.id]);
    expect(s.backend.permissions).toEqual([
      { roleId: s.requirements.roles[0]!.id, resource: "products", actions: ["create", "read", "update", "delete"] },
    ]);
    const r = applySpecOps(s, [{ op: "generateCrud", table: "products", actions: ["read"] }], ctx());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warnings[0]!.message).toContain("Skipped 2");
    s = apply(s, [{ op: "removeEndpoint", endpoint: "DELETE /api/products/:id" }]);
    expect(s.backend.endpoints).toHaveLength(4);
  });

  it("normalizes paths, rejects bad ones and route clashes", () => {
    expect(normalizePath("API/Orders/{orderId}/")).toBe("/api/orders/:orderId");
    let s = apply(withRoles(), [
      { op: "addEndpoint", method: "GET", path: "/api/products/:slug", request: [{ name: "q" }] },
    ]);
    const r = applySpecOps(
      s,
      [
        { op: "addEndpoint", method: "GET", path: "/api/products/:id" },
        { op: "addEndpoint", method: "POST", path: "/api/bad path" },
      ],
      ctx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.opIndex)).toEqual([0, 1]);
    s = apply(s, [{ op: "updateEndpoint", endpoint: "get /api/products/:x", summary: "Find by slug" }]);
    expect(s.backend.endpoints[0]!.summary).toBe("Find by slug");
  });

  it("maps fields to columns by name and reports unknown columns", () => {
    const s = apply(withRoles(), [
      {
        op: "addEndpoint",
        method: "POST",
        path: "/api/products/:id/reprice",
        request: [{ name: "price", from: "products.price", required: true }],
        tables: ["products"],
        roles: ["Admin"],
      },
    ]);
    const e = s.backend.endpoints[0]!;
    expect(e.request[0]).toMatchObject({ type: "number", source: { tableId: db.tables[0]!.id } });
    expect(e.resource).toBe("products");
    const bad = applySpecOps(
      s,
      [{ op: "addEndpoint", method: "GET", path: "/x", response: [{ name: "a", from: "products.nope" }] }],
      ctx(),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]!.message).toContain("Columns: id, name, price, created_at");
  });

  it("sets permissions as full sets and removes empty ones", () => {
    let s = apply(withRoles(), [{ op: "setPermission", role: "Customer", resource: "orders", actions: ["read", "create"] }]);
    expect(s.backend.permissions[0]!.actions).toEqual(["create", "read"]);
    s = apply(s, [{ op: "setPermission", role: "Customer", resource: "orders", actions: [] }]);
    expect(s.backend.permissions).toEqual([]);
  });

  it("validates jobs, env var names and oauth providers", () => {
    const r = applySpecOps(
      withRoles(),
      [
        { op: "addJob", name: "Digest", trigger: "schedule", schedule: "nightly" },
        { op: "addEnvVar", name: "stripe-key" },
        { op: "setAuth", strategy: "oauth" },
        { op: "addJob", name: "Receipt", trigger: "event", schedule: "order.paid" },
      ],
      ctx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.opIndex)).toEqual([0, 1, 2]);
  });

  it("removing a role cleans endpoint roles and permissions", () => {
    let s = apply(withRoles(), [{ op: "generateCrud", table: "products", roles: ["Admin"] }]);
    s = apply(s, [{ op: "removeRole", role: "Admin" }]);
    expect(s.backend.permissions).toEqual([]);
    expect(s.backend.endpoints.every((e) => e.roles.length === 0)).toBe(true);
  });
});

describe("backend validator", () => {
  it("asks for endpoints when the database has tables, with a CRUD fix that applies", () => {
    const s = withRoles();
    const issue = validateBackend(s).find((i) => i.rule === "no-endpoints")!;
    expect(issue.fix!.ops).toHaveLength(2);
    const fixed = apply(s, issue.fix!.ops);
    expect(validateBackend(fixed).map((i) => i.rule)).not.toContain("no-endpoints");
  });

  it("flags public writes, deleted tables and missing env vars, each with a working fix", () => {
    let s = apply(withRoles(), [
      { op: "addEndpoint", method: "POST", path: "/api/contact", authRequired: false, tables: ["products"] },
    ]);
    s = apply(s, [{ op: "dropTable", table: "products" }]);
    const rules = validateBackend(s).map((i) => i.rule);
    expect(rules).toEqual(expect.arrayContaining(["public-write", "endpoint-missing-table", "missing-env"]));
    for (const issue of validateBackend(s).filter((i) => i.fix)) s = apply(s, issue.fix!.ops);
    const after = validateBackend(s).map((i) => i.rule);
    expect(after).not.toContain("public-write");
    expect(after).not.toContain("endpoint-missing-table");
    expect(after).not.toContain("missing-env");
  });
});

describe("OpenAPI", () => {
  const spec = () =>
    apply(withRoles(), [
      { op: "setAppInfo", appName: "Shop" },
      { op: "generateCrud", table: "products", roles: ["Admin"] },
      { op: "addEndpoint", method: "GET", path: "/api/search", authRequired: false, request: [{ name: "q", required: true }] },
    ]);

  it("emits paths, params, bodies, security and roles deterministically", () => {
    const doc = buildOpenApi(spec()) as { info: { title: string }; paths: Record<string, Record<string, Record<string, unknown>>> };
    expect(doc.info.title).toBe("Shop API");
    const get = doc.paths["/api/products/{id}"]!.get!;
    expect(get.parameters).toEqual([{ name: "id", in: "path", required: true, schema: { type: "string" } }]);
    expect(get["x-roles"]).toEqual(["Admin"]);
    const post = doc.paths["/api/products"]!.post as { requestBody: { content: { "application/json": { schema: { required: string[] } } } } };
    expect(post.requestBody.content["application/json"].schema.required).toEqual(["name", "price"]);
    const search = doc.paths["/api/search"]!.get!;
    expect(search.security).toEqual([]);
    expect(search.parameters).toEqual([{ name: "q", in: "query", required: true, schema: { type: "string" } }]);
    expect(JSON.stringify(buildOpenApi(spec()))).toBe(JSON.stringify(doc));
  });

  it("renders YAML with quoting where needed", () => {
    expect(toYaml({ a: "x: y", b: ["1", 2], c: { d: true }, e: [] })).toBe('a: "x: y"\nb:\n  - "1"\n  - 2\nc:\n  d: true\ne: []');
    const yaml = openApiYaml(spec());
    expect(yaml).toContain('openapi: "3.1.0"');
    expect(yaml).toContain("  /api/products/{id}:");
  });
});

describe("mock backend agent", () => {
  it("drafts CRUD and env vars that apply cleanly, then understands permissions and jobs", () => {
    const s0 = withRoles();
    const first = mockModuleDraft("backend", s0, "generate CRUD endpoints for every table");
    const s1 = apply(s0, first.ops);
    expect(s1.backend.endpoints.length).toBe(10);
    expect(s1.backend.envVars.map((v) => v.name)).toEqual(["DATABASE_URL", "SESSION_SECRET"]);

    const perm = mockModuleDraft("backend", s1, "only admins can delete products");
    const s2 = apply(s1, perm.ops);
    expect(s2.backend.permissions.find((p) => p.resource === "products")!.actions).toEqual(["delete"]);

    const job = mockModuleDraft("backend", s2, "send a reminder email every night");
    expect(job.ops).toEqual([
      expect.objectContaining({ op: "addJob", trigger: "schedule", schedule: "0 2 * * *" }),
    ]);
    expect(apply(s2, job.ops).backend.jobs).toHaveLength(1);
    expect(mockModuleDraft("backend", s2, "use OAuth with GitHub").ops).toEqual([
      { op: "setAuth", strategy: "oauth", providers: ["github"] },
    ]);
  });
});
