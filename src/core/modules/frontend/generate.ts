import { singularize } from "../../schema/naming";
import type { Spec } from "../../spec/types";
import { invalid } from "../common";
import type { Endpoint } from "../backend/schema";
import type { DataNeed } from "./schema";

/**
 * Routes and the deterministic page generator. Routes use the Next.js App
 * Router style ("/orders/[id]"); ":id" and "{id}" are accepted and converted.
 * The generator turns the backend's resources (or, before there is an API,
 * the MVP features) into pages, so the AI, the "Generate pages" button and the
 * validator's fixes all produce the same result.
 */

const SEGMENT = /^(?:[a-z0-9][a-z0-9._-]*|\[(?:\.\.\.)?[a-zA-Z_][a-zA-Z0-9_]*\])$/;

/** "/Orders/{id}/" or "orders/:id" → "/orders/[id]". Throws on invalid segments. */
export function normalizeRoute(raw: string, field = "route"): string {
  let r = raw
    .trim()
    .replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, "[$1]")
    .replace(/:([a-zA-Z_][a-zA-Z0-9_]*)/g, "[$1]");
  if (!r.startsWith("/")) r = `/${r}`;
  r = r.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  const segments = r
    .split("/")
    .slice(1)
    .filter(Boolean)
    .map((s) => (s.startsWith("[") ? s : s.toLowerCase().replace(/\s+/g, "-")));
  const bad = segments.find((s) => !SEGMENT.test(s));
  if (bad) invalid(`Route segment '${bad}' is not valid. Use lowercase words, dashes and [params], e.g. /orders/[id].`, field);
  return `/${segments.join("/")}`;
}

/** Routes that differ only in param names are the same route. */
export const routeKey = (route: string) => route.replace(/\[[^\]]+\]/g, "[]");

/** Route params in order: "/a/[id]/b/[slug]" → ["id", "slug"]. */
export const routeParams = (route: string) => [...route.matchAll(/\[(?:\.\.\.)?([a-zA-Z_][a-zA-Z0-9_]*)\]/g)].map((m) => m[1]!);

export interface PageDraft {
  name: string;
  route: string;
  purpose: string;
  roles: string[];
  data: DataNeed[];
}

const words = (s: string) => s.replace(/[-_]+/g, " ").trim();
const sentence = (s: string) => {
  const w = words(s);
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const kebab = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "page";

/** "/api/v1/order-items/:id" → "/order-items/[id]". */
const pageRoute = (apiPath: string) =>
  normalizeRoute(apiPath.replace(/^\/api(?:\/v\d+)?(?=\/|$)/, "") || "/");

/** Pages for each backend resource: a list page, a detail page and a "new" page where the API allows it. */
export function pagesFromEndpoints(spec: Spec): PageDraft[] {
  const byResource = new Map<string, Endpoint[]>();
  for (const e of spec.backend.endpoints) byResource.set(e.resource, [...(byResource.get(e.resource) ?? []), e]);
  const drafts: PageDraft[] = [];
  for (const [resource, endpoints] of byResource) {
    const list = endpoints.find((e) => e.method === "GET" && !e.path.includes(":"));
    const detail = endpoints.find((e) => e.method === "GET" && /\/:[^/]+$/.test(e.path) && e.path.split(":").length === 2);
    const create = endpoints.find((e) => e.method === "POST" && !e.path.includes(":"));
    const plural = sentence(resource);
    const one = singularize(words(resource).toLowerCase().replace(/ /g, "_")).replace(/_/g, " ");
    if (list)
      drafts.push({
        name: plural,
        route: pageRoute(list.path),
        purpose: `Browse ${words(resource).toLowerCase()}.`,
        roles: list.roles,
        data: [{ endpointId: list.id, when: "load" }],
      });
    if (detail)
      drafts.push({
        name: `${sentence(one)} details`,
        route: pageRoute(detail.path),
        purpose: `View one ${one}.`,
        roles: detail.roles,
        data: [{ endpointId: detail.id, when: "load" }],
      });
    if (create && list)
      drafts.push({
        name: `New ${one}`,
        route: `${pageRoute(list.path)}/new`.replace(/^\/\//, "/"),
        purpose: `Create a ${one}.`,
        roles: create.roles,
        data: [{ endpointId: create.id, when: "action" }],
      });
  }
  return drafts;
}

/** One page per MVP feature, for apps that have no API yet. */
export function pagesFromFeatures(spec: Spec): PageDraft[] {
  return spec.requirements.features
    .filter((f) => f.priority === "mvp")
    .map((f) => ({ name: f.name, route: `/${kebab(f.name)}`, purpose: f.description, roles: [], data: [] }));
}

/** What "Generate pages" creates: Home plus the API's (or the features') pages, minus routes that exist. */
export function generatedPages(spec: Spec, from: "endpoints" | "features" = spec.backend.endpoints.length ? "endpoints" : "features"): PageDraft[] {
  const home: PageDraft = { name: "Home", route: "/", purpose: "Landing page.", roles: [], data: [] };
  const drafts = [home, ...(from === "endpoints" ? pagesFromEndpoints(spec) : pagesFromFeatures(spec))];
  const taken = new Set(spec.frontend.pages.map((p) => routeKey(p.route)));
  const names = new Set(spec.frontend.pages.map((p) => p.name.toLowerCase()));
  const out: PageDraft[] = [];
  for (const d of drafts) {
    const key = routeKey(d.route);
    if (taken.has(key) || names.has(d.name.toLowerCase())) continue;
    taken.add(key);
    names.add(d.name.toLowerCase());
    out.push(d);
  }
  return out;
}
