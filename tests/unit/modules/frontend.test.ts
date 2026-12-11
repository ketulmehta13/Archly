import { describe, expect, it } from "vitest";
import { navigationModule, pageComponent, routeTree } from "@/core/modules/frontend/codegen";
import { generatedPages, normalizeRoute, routeParams } from "@/core/modules/frontend/generate";
import { validateFrontend } from "@/core/modules/frontend/validate";
import { applySpecOps, parseSpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { sequentialIds } from "@/core/schema/ids";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { mockModuleDraft } from "@/server/ai/mock-modules";
import { build } from "../helpers";

const ctx = () => ({ newId: sequentialIds(500) });

const db = build([
  {
    op: "addTable",
    name: "products",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "name", type: { kind: "string", length: 200 } },
    ],
    primaryKey: ["id"],
  },
]);

function apply(spec: Spec, ops: SpecOp[]): Spec {
  const r = applySpecOps(spec, ops, ctx());
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.code}: ${e.message}`).join("; "));
  return r.spec;
}

/** Roles, a products API (public list, admin writes) and nothing in the frontend yet. */
const base = () =>
  apply(joinSpec(db, emptyExtras()), [
    { op: "addRole", name: "Admin" },
    { op: "addRole", name: "Customer" },
    { op: "generateCrud", table: "products", roles: ["Admin"] },
    { op: "updateEndpoint", endpoint: "GET /api/products", authRequired: false, roles: [] },
  ]);

const page = (s: Spec, name: string) => s.frontend.pages.find((p) => p.name === name)!;

describe("routes", () => {
  it("normalizes params, case and slashes to App Router style", () => {
    expect(normalizeRoute("Orders/{id}/")).toBe("/orders/[id]");
    expect(normalizeRoute("/orders/:orderId/items")).toBe("/orders/[orderId]/items");
    expect(normalizeRoute("/")).toBe("/");
    expect(routeParams("/a/[id]/b/[...slug]")).toEqual(["id", "slug"]);
  });

  it("rejects invalid segments", () => {
    expect(() => normalizeRoute("/orders/<id>")).toThrow(/not valid/);
  });
});

describe("frontend ops", () => {
  it("adds pages with roles, data, components and a menu entry", () => {
    const s = apply(base(), [
      { op: "addLayout", name: "App shell" },
      {
        op: "addPage",
        name: "Products",
        route: "/products",
        layout: "App shell",
        data: [{ endpoint: "GET /api/products" }],
        components: ["Filters", "Product grid"],
        inMenu: true,
      },
      { op: "addComponent", page: "/products", name: "Product card", parent: "Product grid" },
    ]);
    const p = page(s, "Products");
    expect(p.layoutId).toBe(s.frontend.layouts[0]!.id);
    expect(p.data).toEqual([{ endpointId: s.backend.endpoints.find((e) => e.path === "/api/products" && e.method === "GET")!.id, when: "load" }]);
    expect(p.components.map((c) => c.name)).toEqual(["Filters", "Product grid", "Product card"]);
    expect(p.components[2]!.parentId).toBe(p.components[1]!.id);
    expect(s.frontend.navigation.menu).toEqual([p.id]);
  });

  it("rejects duplicate routes (param names don't matter) and unknown endpoints", () => {
    const s = apply(base(), [{ op: "addPage", name: "Product", route: "/products/[id]" }]);
    const dup = applySpecOps(s, [{ op: "addPage", name: "Other", route: "/products/:slug" }], ctx());
    expect(dup.ok).toBe(false);
    const bad = applySpecOps(s, [{ op: "updatePage", page: "Product", data: [{ endpoint: "GET /api/nope" }] }], ctx());
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]!.path).toBe("ops[0].data[0].endpoint");
  });

  it("removing a page also drops it from the menu and links; removing a component drops its children", () => {
    let s = apply(base(), [
      { op: "addPage", name: "Home", route: "/", inMenu: true },
      { op: "addPage", name: "Products", route: "/products", inMenu: true, components: ["Grid"] },
      { op: "addComponent", page: "Products", name: "Card", parent: "Grid" },
      { op: "addLink", from: "Home", to: "Products" },
    ]);
    s = apply(s, [{ op: "removeComponent", page: "Products", component: "Grid" }]);
    expect(page(s, "Products").components).toEqual([]);
    s = apply(s, [{ op: "removePage", page: "/products" }]);
    expect(s.frontend.navigation.menu).toEqual([page(s, "Home").id]);
    expect(s.frontend.navigation.links).toEqual([]);
  });

  it("removing a role or layout clears references to it", () => {
    let s = apply(base(), [
      { op: "addLayout", name: "Shell" },
      { op: "addPage", name: "Admin", route: "/admin", roles: ["Admin"], layout: "Shell" },
    ]);
    s = apply(s, [{ op: "removeRole", role: "Admin" }, { op: "removeLayout", layout: "Shell" }]);
    expect(page(s, "Admin").roles).toEqual([]);
    expect(page(s, "Admin").layoutId).toBeNull();
  });

  it("links pages and refuses self-links and duplicates", () => {
    const s = apply(base(), [
      { op: "addPage", name: "A", route: "/a" },
      { op: "addPage", name: "B", route: "/b" },
      { op: "addLink", from: "A", to: "B", label: "Next" },
    ]);
    expect(applySpecOps(s, [{ op: "addLink", from: "A", to: "A" }], ctx()).ok).toBe(false);
    expect(applySpecOps(s, [{ op: "addLink", from: "A", to: "B" }], ctx()).ok).toBe(false);
  });

  it("only the frontend agent may use frontend ops", () => {
    const r = parseSpecOps([{ op: "addPage", name: "X", route: "/x" }], ["backend"]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.code).toBe("OUT_OF_SCOPE");
  });
});

describe("page generator", () => {
  it("creates Home plus list, detail and new pages from the API, with menu and links", () => {
    const s = apply(base(), [{ op: "generatePages" }]);
    const routes = s.frontend.pages.map((p) => p.route).sort();
    expect(routes).toEqual(["/", "/products", "/products/[id]", "/products/new"]);
    const list = page(s, "Products");
    expect(s.frontend.navigation.menu).toEqual([page(s, "Home").id, list.id]);
    expect(s.frontend.navigation.links.filter((l) => l.from === list.id)).toHaveLength(2);
    // the "new" page carries the create endpoint's roles
    const create = s.frontend.pages.find((p) => p.route === "/products/new")!;
    expect(create.roles).toEqual([s.requirements.roles.find((r) => r.name === "Admin")!.id]);
  });

  it("is idempotent and falls back to MVP features when there is no API", () => {
    const once = apply(base(), [{ op: "generatePages" }]);
    expect(generatedPages(once)).toEqual([]);
    const features = apply(joinSpec(db, emptyExtras()), [
      { op: "addFeature", name: "Order history", priority: "mvp" },
      { op: "addFeature", name: "Wishlist", priority: "later" },
      { op: "generatePages" },
    ]);
    expect(features.frontend.pages.map((p) => p.route)).toEqual(["/", "/order-history"]);
  });
});

describe("frontend validator", () => {
  it("asks for pages when there is something to build them from (linked to the primary action)", () => {
    const issue = validateFrontend(base()).find((i) => i.rule === "no-pages")!;
    expect(issue.primary).toBe(true);
    expect(validateFrontend(apply(base(), issue.fix!.ops))).not.toContainEqual(expect.objectContaining({ rule: "no-pages" }));
    expect(validateFrontend(joinSpec(db, emptyExtras()))).toEqual([]);
  });

  it("reports deleted endpoints and unreachable pages, with working fixes", () => {
    let s = apply(base(), [
      { op: "addPage", name: "Home", route: "/", inMenu: true },
      { op: "addPage", name: "Products", route: "/products", data: [{ endpoint: "GET /api/products" }] },
    ]);
    const unreachable = validateFrontend(s).find((i) => i.rule === "unreachable-page")!;
    s = apply(s, unreachable.fix!.ops);
    expect(validateFrontend(s).map((i) => i.rule)).not.toContain("unreachable-page");

    s = apply(s, [{ op: "removeEndpoint", endpoint: "GET /api/products" }]);
    const gone = validateFrontend(s).find((i) => i.rule === "page-missing-endpoint")!;
    expect(gone.severity).toBe("error");
    s = apply(s, gone.fix!.ops);
    expect(page(s, "Products").data).toEqual([]);
  });

  it("flags public pages that call sign-in endpoints and roles that cannot call an endpoint", () => {
    const s = apply(base(), [
      { op: "addPage", name: "Edit", route: "/products/[id]/edit", data: [{ endpoint: "PATCH /api/products/:id" }], inMenu: true },
      { op: "addPage", name: "Shop", route: "/shop", roles: ["Customer"], data: [{ endpoint: "POST /api/products" }], inMenu: true },
    ]);
    const rules = validateFrontend(s).map((i) => i.rule);
    expect(rules).toContain("public-page-private-data");
    expect(rules).toContain("role-mismatch");
  });

  it("asks for a menu when there are pages but none in it", () => {
    const s = apply(base(), [{ op: "addPage", name: "Home", route: "/" }, { op: "addPage", name: "About", route: "/about" }]);
    const issue = validateFrontend(s).find((i) => i.rule === "empty-menu")!;
    expect(apply(s, issue.fix!.ops).frontend.navigation.menu).toHaveLength(2);
  });
});

describe("frontend codegen", () => {
  it("prints the App Router file tree and a typed navigation module, deterministically", () => {
    const s = apply(base(), [{ op: "generatePages" }]);
    const tree = routeTree(s);
    expect(tree).toContain("app/\n  layout.tsx\n  page.tsx");
    expect(tree).toMatch(/products\/\n\s+page\.tsx\s+Products/);
    expect(tree).toContain("[id]/");
    const nav = navigationModule(s);
    expect(nav).toContain('{ label: "Products", href: "/products" }');
    expect(nav).toContain('endpoint: "GET /api/products/:id", when: "load"');
    expect(navigationModule(s)).toBe(nav);
  });

  it("uses React Router paths for React + Vite", () => {
    const s = apply(base(), [{ op: "generatePages" }, { op: "setFramework", framework: "react-vite" }]);
    expect(routeTree(s)).toContain("ProductDetailsPage.tsx");
    expect(navigationModule(s)).toContain('path: "/products/:id"');
    expect(pageComponent("Order history")).toBe("OrderHistoryPage");
  });
});

describe("frontend mock agent", () => {
  it("drafts valid ops for common requests", () => {
    const s = base();
    for (const request of ["create a page for every resource", "add a dashboard page for admins", "use React"]) {
      const d = mockModuleDraft("frontend", s, request);
      expect(d.ops.length, request).toBeGreaterThan(0);
      expect(applySpecOps(s, d.ops as SpecOp[], ctx()).ok, request).toBe(true);
    }
    const dash = mockModuleDraft("frontend", s, "add a dashboard page for admins").ops[0] as { roles?: string[]; route: string };
    expect(dash.roles).toEqual(["Admin"]);
    expect(dash.route).toBe("/dashboard");
  });

  it("sets the menu from page names", () => {
    const s = apply(base(), [{ op: "generatePages" }]);
    const d = mockModuleDraft("frontend", s, "put Products and Home in the main menu");
    expect(d.ops).toEqual([{ op: "setMenu", pages: ["Products", "Home"] }]);
  });
});
