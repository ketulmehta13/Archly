import { z } from "zod";
import type { Spec } from "../../spec/types";
import {
  assertFreeName,
  cleanName,
  findItem,
  invalid,
  nameInput,
  removeById,
  replaceById,
  runModuleOps,
  sameItemName,
  uniq,
} from "../common";
import type { ModuleContext } from "../common";
import type { SectionResult } from "../database/ops";
import { findEndpoint } from "../backend/ops";
import { generatedPages, normalizeRoute, routeKey } from "./generate";
import { DATA_WHEN, FRAMEWORKS } from "./schema";
import type { DataNeed, Frontend, Page, UiComponent } from "./schema";

/**
 * Frontend ops. Pages are referenced by name or route, components by name
 * within their page, layouts by name, endpoints as "METHOD /path" and roles by
 * name; all are stored as stable ids.
 */

const routeInput = z.string().trim().min(1).max(200);
const dataInput = z.strictObject({
  endpoint: z.string().trim().min(1).max(220),
  when: z.enum(DATA_WHEN).optional(),
});
const pageFields = {
  purpose: z.string().max(1000).optional(),
  roles: z.array(nameInput).max(50).optional(),
  /** Layout name; null removes the layout. */
  layout: nameInput.nullable().optional(),
  data: z.array(dataInput).max(50).optional(),
};

export const frontendOpSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("setFramework"), framework: z.enum(FRAMEWORKS) }),
  z.strictObject({
    op: z.literal("addPage"),
    name: nameInput,
    route: routeInput,
    ...pageFields,
    /** Top-level component names. */
    components: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
    inMenu: z.boolean().optional(),
  }),
  z.strictObject({ op: z.literal("updatePage"), page: routeInput, name: nameInput.optional(), route: routeInput.optional(), ...pageFields }),
  z.strictObject({ op: z.literal("removePage"), page: routeInput }),
  z.strictObject({
    op: z.literal("addComponent"),
    page: routeInput,
    name: z.string().trim().min(1).max(80),
    parent: z.string().trim().min(1).max(80).optional(),
  }),
  z.strictObject({ op: z.literal("removeComponent"), page: routeInput, component: z.string().trim().min(1).max(80) }),
  z.strictObject({ op: z.literal("addLayout"), name: nameInput, description: z.string().max(500).optional() }),
  z.strictObject({
    op: z.literal("updateLayout"),
    layout: nameInput,
    name: nameInput.optional(),
    description: z.string().max(500).optional(),
  }),
  z.strictObject({ op: z.literal("removeLayout"), layout: nameInput }),
  /** The full main menu, in order. */
  z.strictObject({ op: z.literal("setMenu"), pages: z.array(routeInput).max(50) }),
  z.strictObject({ op: z.literal("addLink"), from: routeInput, to: routeInput, label: z.string().trim().max(80).optional() }),
  z.strictObject({ op: z.literal("removeLink"), from: routeInput, to: routeInput }),
  /** Home plus list / detail / new pages for each API resource (or one per MVP feature before there is an API). */
  z.strictObject({ op: z.literal("generatePages"), from: z.enum(["endpoints", "features"]).optional() }),
]);

export type FrontendOp = z.infer<typeof frontendOpSchema>;
type DataInput = z.infer<typeof dataInput>;
export const FRONTEND_OP_KINDS: readonly string[] = frontendOpSchema.options.map((o) => o.shape.op.value);

/** A page by id, name or route. */
export function findPage(f: Frontend, ref: string, field = "page"): Page {
  const byIdOrName = f.pages.find((p) => p.id === ref) ?? f.pages.find((p) => sameItemName(p.name, ref));
  if (byIdOrName) return byIdOrName;
  if (/^[/:{[a-z0-9]/i.test(ref.trim()) && ref.includes("/")) {
    try {
      const key = routeKey(normalizeRoute(ref, field));
      const hit = f.pages.find((p) => routeKey(p.route) === key);
      if (hit) return hit;
    } catch {
      // not a route: fall through to the error below
    }
  }
  const known = f.pages
    .slice(0, 25)
    .map((p) => `'${p.name}' (${p.route})`)
    .join(", ");
  invalid(`Page '${ref}' does not exist.${known ? ` Existing: ${known}.` : " There are none yet."}`, field);
}

function assertFreeRoute(f: Frontend, route: string, except?: string) {
  const clash = f.pages.find((p) => p.id !== except && routeKey(p.route) === routeKey(route));
  if (clash) invalid(`Route ${route} is already used by page '${clash.name}'.`, "route");
}

const roleIds = (spec: Spec, list: string[] | undefined) =>
  list && uniq(list.map((r, j) => findItem(spec.requirements.roles, r, "Role", `roles[${j}]`).id));

function dataNeeds(spec: Spec, list: DataInput[] | undefined): DataNeed[] | undefined {
  if (!list) return undefined;
  const seen = new Set<string>();
  const out: DataNeed[] = [];
  list.forEach((d, j) => {
    const e = findEndpoint(spec.backend, d.endpoint, `data[${j}].endpoint`);
    if (seen.has(e.id)) return;
    seen.add(e.id);
    out.push({ endpointId: e.id, when: d.when ?? (e.method === "GET" ? "load" : "action") });
  });
  return out;
}

function layoutId(spec: Spec, ref: string | null | undefined): string | null | undefined {
  if (ref === undefined) return undefined;
  if (ref === null) return null;
  return findItem(spec.frontend.layouts, ref, "Layout", "layout").id;
}

const withFrontend = (spec: Spec, frontend: Frontend): Spec => ({ ...spec, frontend });

/** A component and all of its descendants. */
function subtree(components: UiComponent[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of components)
      if (c.parentId && out.has(c.parentId) && !out.has(c.id)) {
        out.add(c.id);
        grew = true;
      }
  }
  return out;
}

function step(spec: Spec, op: FrontendOp, ctx: ModuleContext, warn: (m: string) => void): Spec {
  const f = spec.frontend;
  switch (op.op) {
    case "setFramework":
      return withFrontend(spec, { ...f, framework: op.framework });

    case "addPage": {
      assertFreeName(f.pages, op.name, "Page");
      const route = normalizeRoute(op.route);
      assertFreeRoute(f, route);
      const components = op.components ?? [];
      if (new Set(components.map((c) => c.toLowerCase())).size !== components.length)
        invalid("Component names must be unique within a page.", "components");
      const page: Page = {
        id: ctx.newId("pag"),
        name: cleanName(op.name),
        route,
        purpose: op.purpose ?? "",
        roles: roleIds(spec, op.roles) ?? [],
        layoutId: layoutId(spec, op.layout) ?? null,
        components: components.map((name) => ({ id: ctx.newId("cmp"), name: cleanName(name), parentId: null })),
        data: dataNeeds(spec, op.data) ?? [],
      };
      const menu = op.inMenu ? [...f.navigation.menu, page.id] : f.navigation.menu;
      return withFrontend(spec, { ...f, pages: [...f.pages, page], navigation: { ...f.navigation, menu } });
    }

    case "updatePage": {
      const p = findPage(f, op.page);
      if (op.name !== undefined) assertFreeName(f.pages, op.name, "Page", "name", p.id);
      const route = op.route !== undefined ? normalizeRoute(op.route) : p.route;
      if (route !== p.route) assertFreeRoute(f, route, p.id);
      const layout = layoutId(spec, op.layout);
      const next: Page = {
        ...p,
        route,
        ...(op.name !== undefined ? { name: cleanName(op.name) } : {}),
        ...(op.purpose !== undefined ? { purpose: op.purpose } : {}),
        ...(op.roles ? { roles: roleIds(spec, op.roles)! } : {}),
        ...(layout !== undefined ? { layoutId: layout } : {}),
        ...(op.data ? { data: dataNeeds(spec, op.data)! } : {}),
      };
      return withFrontend(spec, { ...f, pages: replaceById(f.pages, p.id, next) });
    }

    case "removePage": {
      const p = findPage(f, op.page);
      return withFrontend(spec, {
        ...f,
        pages: removeById(f.pages, p.id),
        navigation: {
          menu: f.navigation.menu.filter((id) => id !== p.id),
          links: f.navigation.links.filter((l) => l.from !== p.id && l.to !== p.id),
        },
      });
    }

    case "addComponent": {
      const p = findPage(f, op.page);
      assertFreeName(p.components, op.name, "Component");
      const parent = op.parent ? findItem(p.components, op.parent, "Component", "parent") : null;
      const next = {
        ...p,
        components: [...p.components, { id: ctx.newId("cmp"), name: cleanName(op.name), parentId: parent?.id ?? null }],
      };
      return withFrontend(spec, { ...f, pages: replaceById(f.pages, p.id, next) });
    }

    case "removeComponent": {
      const p = findPage(f, op.page);
      const c = findItem(p.components, op.component, "Component", "component");
      const gone = subtree(p.components, c.id);
      if (gone.size > 1) warn(`Also removed ${gone.size - 1} component${gone.size === 2 ? "" : "s"} inside ${c.name}.`);
      const next = { ...p, components: p.components.filter((x) => !gone.has(x.id)) };
      return withFrontend(spec, { ...f, pages: replaceById(f.pages, p.id, next) });
    }

    case "addLayout": {
      assertFreeName(f.layouts, op.name, "Layout");
      return withFrontend(spec, {
        ...f,
        layouts: [...f.layouts, { id: ctx.newId("lay"), name: cleanName(op.name), description: op.description ?? "" }],
      });
    }

    case "updateLayout": {
      const l = findItem(f.layouts, op.layout, "Layout", "layout");
      if (op.name !== undefined) assertFreeName(f.layouts, op.name, "Layout", "name", l.id);
      const next = {
        ...l,
        ...(op.name !== undefined ? { name: cleanName(op.name) } : {}),
        ...(op.description !== undefined ? { description: op.description } : {}),
      };
      return withFrontend(spec, { ...f, layouts: replaceById(f.layouts, l.id, next) });
    }

    case "removeLayout": {
      const l = findItem(f.layouts, op.layout, "Layout", "layout");
      return withFrontend(spec, {
        ...f,
        layouts: removeById(f.layouts, l.id),
        pages: f.pages.map((p) => (p.layoutId === l.id ? { ...p, layoutId: null } : p)),
      });
    }

    case "setMenu": {
      const ids = uniq(op.pages.map((ref, j) => findPage(f, ref, `pages[${j}]`).id));
      return withFrontend(spec, { ...f, navigation: { ...f.navigation, menu: ids } });
    }

    case "addLink": {
      const from = findPage(f, op.from, "from");
      const to = findPage(f, op.to, "to");
      if (from.id === to.id) invalid(`A page cannot link to itself ('${from.name}').`, "to");
      if (f.navigation.links.some((l) => l.from === from.id && l.to === to.id))
        invalid(`'${from.name}' already links to '${to.name}'.`, "to");
      const link = { id: ctx.newId("lnk"), from: from.id, to: to.id, label: op.label ?? "" };
      return withFrontend(spec, { ...f, navigation: { ...f.navigation, links: [...f.navigation.links, link] } });
    }

    case "removeLink": {
      const from = findPage(f, op.from, "from");
      const to = findPage(f, op.to, "to");
      const link = f.navigation.links.find((l) => l.from === from.id && l.to === to.id);
      if (!link) invalid(`'${from.name}' does not link to '${to.name}'.`, "to");
      return withFrontend(spec, { ...f, navigation: { ...f.navigation, links: removeById(f.navigation.links, link.id) } });
    }

    case "generatePages": {
      if (op.from === "endpoints" && spec.backend.endpoints.length === 0)
        invalid("There are no endpoints yet. Use \"from\": \"features\", or add endpoints in the Backend module.", "from");
      const drafts = generatedPages(spec, op.from);
      if (drafts.length === 0) {
        warn("Every generated page already exists.");
        return spec;
      }
      const pages: Page[] = drafts.map((d) => ({
        id: ctx.newId("pag"),
        name: d.name,
        route: d.route,
        purpose: d.purpose,
        roles: d.roles,
        layoutId: null,
        components: [],
        data: d.data,
      }));
      const all = [...f.pages, ...pages];
      // Top-level pages (no params, not a "new" form) join the menu; each list page links to its detail and new pages.
      const menu = uniq([
        ...f.navigation.menu,
        ...pages.filter((p) => !p.route.includes("[") && !p.route.endsWith("/new")).map((p) => p.id),
      ]);
      const links = [...f.navigation.links];
      for (const p of pages) {
        if (p.route === "/" || !(p.route.includes("[") || p.route.endsWith("/new"))) continue;
        const parentRoute = p.route.replace(/\/(?:\[[^\]]+\]|new)$/, "") || "/";
        const parent = all.find((x) => x.route === parentRoute);
        if (parent && !links.some((l) => l.from === parent.id && l.to === p.id))
          links.push({ id: ctx.newId("lnk"), from: parent.id, to: p.id, label: "" });
      }
      return withFrontend(spec, { ...f, pages: all, navigation: { menu: menu.slice(0, 50), links } });
    }
  }
}

export function applyFrontendSection(
  spec: Spec,
  ops: readonly FrontendOp[],
  indexOf: (i: number) => number,
  ctx: ModuleContext,
): SectionResult {
  const r = runModuleOps(spec, ops, (draft, op, warn) => step(draft, op, ctx, warn), indexOf);
  return { spec: r.section, errors: r.ok ? [] : r.errors, warnings: r.warnings };
}

export function describeFrontendOp(op: FrontendOp): string {
  switch (op.op) {
    case "setFramework":
      return `Use ${op.framework}`;
    case "addPage":
      return `Add page ${op.name} (${op.route})`;
    case "updatePage":
      return `Update page ${op.page}`;
    case "removePage":
      return `Remove page ${op.page}`;
    case "addComponent":
      return `Add component ${op.name} to ${op.page}`;
    case "removeComponent":
      return `Remove component ${op.component} from ${op.page}`;
    case "addLayout":
      return `Add layout ${op.name}`;
    case "updateLayout":
      return `Update layout ${op.layout}`;
    case "removeLayout":
      return `Remove layout ${op.layout}`;
    case "setMenu":
      return op.pages.length ? `Main menu: ${op.pages.join(", ")}` : "Empty the main menu";
    case "addLink":
      return `Link ${op.from} → ${op.to}`;
    case "removeLink":
      return `Remove link ${op.from} → ${op.to}`;
    case "generatePages":
      return `Generate pages from the ${op.from ?? "API"}`;
  }
}

export const frontendOpTone = (op: FrontendOp): "add" | "remove" | "change" =>
  op.op.startsWith("add") || op.op === "generatePages" ? "add" : op.op.startsWith("remove") ? "remove" : "change";
