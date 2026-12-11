import type { SpecIssue } from "../../spec/issues";
import type { Spec } from "../../spec/types";
import { endpointLabel } from "../backend/schema";
import { generatedPages, routeParams } from "./generate";
import type { FrontendOp } from "./ops";

/**
 * Frontend validator: dangling references (roles, endpoints, layouts),
 * navigation gaps (no menu, pages nobody can reach) and pages whose data does
 * not match who can see them. Quiet while the module is empty and there is
 * nothing to build pages from.
 */
export function validateFrontend(spec: Spec): SpecIssue[] {
  const f = spec.frontend;
  const issues: SpecIssue[] = [];
  const add = (i: Omit<SpecIssue, "module">) => issues.push({ module: "frontend", ...i });
  const fix = (label: string, ops: FrontendOp[]) => ({ label, ops });
  const roles = new Map(spec.requirements.roles.map((r) => [r.id, r]));
  const endpoints = new Map(spec.backend.endpoints.map((e) => [e.id, e]));
  const layouts = new Set(f.layouts.map((l) => l.id));

  if (f.pages.length === 0) {
    if (generatedPages(spec).length > 1)
      add({
        id: "fe:no-pages",
        rule: "no-pages",
        severity: "warning",
        title: "No pages yet",
        message: spec.backend.endpoints.length
          ? "The API has endpoints but the app has no pages."
          : "The requirements have MVP features but the app has no pages.",
        fix: fix("Generate pages", [{ op: "generatePages" }]),
        primary: true,
      });
    return issues;
  }

  const reachable = new Set([...f.navigation.menu, ...f.navigation.links.map((l) => l.to)]);

  for (const p of f.pages) {
    const target = { kind: "page", id: p.id };
    const goneRoles = p.roles.filter((id) => !roles.has(id));
    if (goneRoles.length)
      add({
        id: `fe:page-missing-role:${p.id}`,
        rule: "page-missing-role",
        severity: "error",
        title: "Deleted role",
        message: `Page '${p.name}' is restricted to a role that no longer exists.`,
        target,
        fix: fix("Remove the deleted role", [
          { op: "updatePage", page: p.id, roles: p.roles.filter((id) => roles.has(id)).map((id) => roles.get(id)!.name) },
        ]),
      });

    const goneData = p.data.filter((d) => !endpoints.has(d.endpointId));
    if (goneData.length)
      add({
        id: `fe:page-missing-endpoint:${p.id}`,
        rule: "page-missing-endpoint",
        severity: "error",
        title: "Deleted endpoint",
        message: `Page '${p.name}' loads data from ${goneData.length === 1 ? "an endpoint that no longer exists" : `${goneData.length} endpoints that no longer exist`}.`,
        target,
        fix: fix("Remove the missing data", [
          {
            op: "updatePage",
            page: p.id,
            data: p.data
              .filter((d) => endpoints.has(d.endpointId))
              .map((d) => ({ endpoint: endpointLabel(endpoints.get(d.endpointId)!), when: d.when })),
          },
        ]),
        aiPrompt: `Page '${p.name}' (${p.route}) used an endpoint that was deleted. Pick the endpoints it should load now.`,
      });

    if (p.layoutId && !layouts.has(p.layoutId))
      add({
        id: `fe:page-missing-layout:${p.id}`,
        rule: "page-missing-layout",
        severity: "warning",
        title: "Deleted layout",
        message: `Page '${p.name}' uses a layout that no longer exists.`,
        target,
        fix: fix("Use no layout", [{ op: "updatePage", page: p.id, layout: null }]),
      });

    if (p.route !== "/" && !reachable.has(p.id) && f.navigation.menu.length > 0) {
      const top = routeParams(p.route).length === 0;
      add({
        id: `fe:unreachable:${p.id}`,
        rule: "unreachable-page",
        severity: "warning",
        title: "Page nobody can reach",
        message: `'${p.name}' (${p.route}) is not in the main menu and no page links to it.`,
        target,
        ...(top
          ? {
              fix: fix("Add to the main menu", [
                {
                  op: "setMenu",
                  pages: [...f.navigation.menu, p.id].map((id) => f.pages.find((x) => x.id === id)?.name ?? id),
                },
              ]),
            }
          : { aiPrompt: `Link page '${p.name}' (${p.route}) from the page that lists these items.` }),
      });
    }

    if (routeParams(p.route).length > 0 && !p.data.some((d) => d.when === "load"))
      add({
        id: `fe:param-no-data:${p.id}`,
        rule: "param-no-data",
        severity: "info",
        title: "Nothing loaded",
        message: `'${p.name}' has a route parameter (${p.route}) but loads no data for it.`,
        target,
        aiPrompt: `Which endpoint should page '${p.name}' (${p.route}) load on page load?`,
      });

    for (const d of p.data) {
      const e = endpoints.get(d.endpointId);
      if (!e) continue;
      if (p.roles.length === 0 && e.authRequired)
        add({
          id: `fe:public-private:${p.id}:${e.id}`,
          rule: "public-page-private-data",
          severity: "warning",
          title: "Public page, private data",
          message: `'${p.name}' is public but calls ${endpointLabel(e)}, which requires sign-in.`,
          target,
          aiPrompt: `Page '${p.name}' is public but calls ${endpointLabel(e)}, which requires sign-in. Restrict the page to the right roles.`,
        });
      else if (e.roles.length && p.roles.some((r) => roles.has(r) && !e.roles.includes(r))) {
        const missing = p.roles.filter((r) => roles.has(r) && !e.roles.includes(r)).map((r) => roles.get(r)!.name);
        add({
          id: `fe:role-mismatch:${p.id}:${e.id}`,
          rule: "role-mismatch",
          severity: "warning",
          title: "Role cannot call endpoint",
          message: `${missing.join(", ")} can open '${p.name}' but may not call ${endpointLabel(e)}.`,
          target,
        });
      }
    }
  }

  if (f.navigation.menu.length === 0) {
    const top = f.pages.filter((p) => routeParams(p.route).length === 0 && !p.route.endsWith("/new")).slice(0, 6);
    add({
      id: "fe:empty-menu",
      rule: "empty-menu",
      severity: "warning",
      title: "No main menu",
      message: "The app has pages but no main menu.",
      ...(top.length ? { fix: fix("Build the menu", [{ op: "setMenu", pages: top.map((p) => p.name) }]) } : {}),
    });
  }

  return issues;
}
