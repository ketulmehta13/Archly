import type { Spec } from "../../spec/types";
import { endpointLabel } from "../backend/schema";
import { DATA_WHEN, FRAMEWORKS } from "./schema";

/** Prompt pieces for the Frontend agent (see server/ai/module-draft). */

export const FRONTEND_ROLE =
  "a senior frontend engineer and UX architect. You design the app's screens: pages with routes, who can see them, their main components, the data each loads from the API, shared layouts and the navigation (main menu and links between pages)";

const q = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join("|");

export const FRONTEND_OP_REFERENCE = `Ops (pages are referenced by name or route; endpoints as "METHOD /path"; roles and layouts by name):
  {"op":"setFramework","framework":${q(FRAMEWORKS)}}
  {"op":"generatePages","from"?:"endpoints"|"features"}   → Home plus list / detail / new pages for each API resource (or one per MVP feature), added to the menu and linked
  {"op":"addPage","name":string,"route":"/orders/[id]","purpose"?,"roles"?:[<role>],"layout"?:<layout>,"data"?:[Data],"components"?:[string],"inMenu"?:bool}
  {"op":"updatePage","page":<page>,"name"?,"route"?,"purpose"?,"roles"?,"layout"?:<layout>|null,"data"?:[Data]}   lists replace the old ones
  {"op":"removePage","page":<page>}
  {"op":"addComponent","page":<page>,"name":string,"parent"?:<component>}  {"op":"removeComponent","page":<page>,"component":<component>}
  {"op":"addLayout","name":string,"description"?}  {"op":"updateLayout","layout":<layout>,...}  {"op":"removeLayout","layout":<layout>}
  {"op":"setMenu","pages":[<page>]}   the full main menu, in order
  {"op":"addLink","from":<page>,"to":<page>,"label"?}  {"op":"removeLink","from":<page>,"to":<page>}
  Data: {"endpoint":"METHOD /path","when"?:${q(DATA_WHEN)}}   when defaults to "load" for GET, "action" otherwise

Conventions:
  - Routes are lowercase, kebab-case, with [params]: /order-items/[id]. "/" is Home.
  - roles restrict who can open a page; empty = public. A page's roles should be allowed to call the endpoints it uses.
  - Components are the page's main building blocks in plain words ("Order table", "Filters", "Checkout form"), nested with "parent".
  - Keep the main menu short (3 to 7 top-level pages). Detail and form pages are reached through links, not the menu.
  - Use only roles and endpoints that exist in the context below. You cannot change the requirements, database or backend.`;

export const FRONTEND_EXAMPLE = `Example. Request: "customers browse products and check out; admins get a dashboard". Response:
{"reply":"Added a product catalogue with details, a checkout page and an admin dashboard, with Home, Products and Dashboard in the menu.","ops":[
 {"op":"addLayout","name":"App shell","description":"Header with the main menu and a footer."},
 {"op":"addPage","name":"Products","route":"/products","purpose":"Browse the catalogue.","layout":"App shell","data":[{"endpoint":"GET /api/products"}],"components":["Filters","Product grid"],"inMenu":true},
 {"op":"addPage","name":"Product details","route":"/products/[id]","purpose":"One product with an add-to-cart button.","layout":"App shell","data":[{"endpoint":"GET /api/products/:id"}]},
 {"op":"addPage","name":"Checkout","route":"/checkout","roles":["Customer"],"layout":"App shell","data":[{"endpoint":"POST /api/orders","when":"action"}],"components":["Cart summary","Payment form"]},
 {"op":"addPage","name":"Dashboard","route":"/admin","roles":["Admin"],"layout":"App shell","components":["Sales chart","Recent orders"],"inMenu":true},
 {"op":"addLink","from":"Products","to":"Product details"},
 {"op":"addLink","from":"Product details","to":"Checkout","label":"Buy now"}]}`;

export function frontendToText(spec: Spec): string {
  const f = spec.frontend;
  const roleName = (id: string) => spec.requirements.roles.find((r) => r.id === id)?.name ?? "(deleted role)";
  const endpoint = (id: string) => {
    const e = spec.backend.endpoints.find((x) => x.id === id);
    return e ? endpointLabel(e) : "(deleted endpoint)";
  };
  const pageName = (id: string) => f.pages.find((p) => p.id === id)?.name ?? "?";
  const lines = [`Framework: ${f.framework}.`];
  if (f.layouts.length) lines.push(`Layouts: ${f.layouts.map((l) => l.name).join(", ")}`);
  lines.push("Pages:");
  for (const p of f.pages) {
    const layout = f.layouts.find((l) => l.id === p.layoutId)?.name;
    const extras = [
      p.roles.length ? `roles ${p.roles.map(roleName).join(", ")}` : "public",
      layout ? `layout ${layout}` : "",
      p.data.length ? `data ${p.data.map((d) => `${endpoint(d.endpointId)} (${d.when})`).join(", ")}` : "",
      p.components.length ? `components ${p.components.map((c) => c.name).join(", ")}` : "",
    ].filter(Boolean);
    lines.push(`  - ${p.name} ${p.route}${p.purpose ? `: ${p.purpose}` : ""} [${extras.join("; ")}]`);
  }
  if (!f.pages.length) lines.push("  (none)");
  lines.push(`Main menu: ${f.navigation.menu.map(pageName).join(", ") || "(empty)"}`);
  if (f.navigation.links.length)
    lines.push(`Links: ${f.navigation.links.map((l) => `${pageName(l.from)} → ${pageName(l.to)}`).join(", ")}`);
  return lines.join("\n");
}

/** What the Frontend agent sees: requirements, the API (read-only) and the current frontend. */
export function frontendContext(spec: Spec): string {
  const r = spec.requirements;
  const req = [
    r.appName ? `App: ${r.appName}${r.pitch ? ` (${r.pitch})` : ""}` : "",
    `Roles: ${r.roles.map((x) => x.name).join(", ") || "(none)"}`,
    `MVP features: ${r.features.filter((f) => f.priority === "mvp").map((f) => f.name).join(", ") || "(none)"}`,
  ]
    .filter(Boolean)
    .join("\n");
  const roleName = (id: string) => r.roles.find((x) => x.id === id)?.name ?? "?";
  const api = spec.backend.endpoints.length
    ? spec.backend.endpoints
        .map(
          (e) =>
            `  - ${endpointLabel(e)}${e.summary ? `: ${e.summary}` : ""} [${e.authRequired ? "auth" : "public"}${e.roles.length ? `; roles ${e.roles.map(roleName).join(", ")}` : ""}]`,
        )
        .join("\n")
    : "  (no endpoints yet)";
  return `Requirements (read-only):\n${req}\n\nAPI endpoints (read-only):\n${api}\n\nCurrent frontend:\n${frontendToText(spec)}`;
}
