import { contrastChecks } from "@/core/modules/design/contrast";
import type { ModuleId } from "@/core/modules/common";
import { applySpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { emptySchema } from "@/core/schema/types";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { buildTemplate, findTemplate } from "@/core/templates";
import { mockModuleDraft } from "@/server/ai/mock-modules";

/**
 * Scoring for the module-agent eval (requirements, backend, frontend, design).
 * Like the database eval, expectations describe the resulting spec, not an
 * exact op list, so any correct way to reach the goal scores. Names match
 * case-insensitively, `a|b` accepts alternatives, and item names match when
 * one contains the other ("Checkout" matches "Checkout flow").
 */

export const AGENT_MODULES = ["requirements", "backend", "frontend", "design"] as const;
export type AgentModule = (typeof AGENT_MODULES)[number];

export interface ModuleExpectations {
  /** The draft must propose no ops (questions, out-of-scope requests). */
  noOps?: boolean;
  /** Op kinds that must appear in the draft. */
  ops?: string[];

  // requirements
  appName?: string;
  features?: string[];
  absentFeatures?: string[];
  /** `Feature=mvp|later`. */
  featurePriority?: string[];
  roles?: string[];
  absentRoles?: string[];
  minFeatures?: number;
  minStories?: number;
  /** Note categories that must be present. */
  notes?: string[];

  // backend
  stack?: string;
  auth?: string;
  oauthProviders?: string[];
  /** `METHOD resource`, e.g. `POST products` (resource is matched inside the path). */
  endpoints?: string[];
  absentEndpoints?: string[];
  minEndpoints?: number;
  /** `Role:action:resource`, e.g. `Admin:delete:products`. */
  permissions?: string[];
  /** `Role:action:resource` the role must NOT have. */
  absentPermissions?: string[];
  jobs?: string[];
  /** `Job=<cron prefix>`, e.g. `cleanup=0 2`. */
  jobSchedules?: string[];
  envVars?: string[];

  // frontend
  framework?: string;
  pages?: string[];
  absentPages?: string[];
  minPages?: number;
  /** Page names that must be in the main menu. */
  menu?: string[];
  /** `From->To`. */
  links?: string[];
  /** `Page:Role`. */
  pageRoles?: string[];

  // design
  preset?: string;
  /** `token:hue`, hue one of red, orange, yellow, green, teal, blue, purple, pink, gray. Light mode. */
  colors?: string[];
  headingFont?: string;
  bodyFont?: string;
  radiusAtLeast?: number;
  radiusAtMost?: number;
  density?: string;
  /** Every contrast check passes in both modes. */
  contrastOk?: boolean;
}

export interface ModuleCase {
  id: string;
  module: AgentModule;
  /** `blank` or a template id (its database; other sections empty). */
  base: string;
  /** Sections to prefill with the offline agent first: `requirements: <idea>`, `backend: <request>`, `frontend: <request>`. */
  setup?: string[];
  prompt: string;
  expect: ModuleExpectations;
}

export interface Check {
  label: string;
  pass: boolean;
}

/** The spec a case starts from. Setup uses the deterministic offline agents, so every provider sees the same state. */
export function baseSpec(c: Pick<ModuleCase, "id" | "base" | "setup">): Spec {
  let db;
  if (c.base === "blank") db = emptySchema("postgres");
  else if (findTemplate(c.base)) db = buildTemplate(c.base, "postgres");
  else throw new Error(`${c.id}: unknown base "${c.base}"`);
  let spec = joinSpec(db, emptyExtras());
  for (const step of c.setup ?? []) {
    const i = step.indexOf(":");
    const module = step.slice(0, i).trim() as ModuleId;
    const request = step.slice(i + 1).trim();
    const draft = mockModuleDraft(module, spec, request);
    const applied = applySpecOps(spec, draft.ops);
    if (!applied.ok) throw new Error(`${c.id}: setup "${step}" failed: ${applied.errors[0]?.message}`);
    spec = applied.spec;
  }
  return spec;
}

const alts = (s: string) => s.toLowerCase().split("|").map((x) => x.trim());
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Item names: equal, or one contains the other, after normalising punctuation and case. */
export function nameMatches(actual: string, pattern: string): boolean {
  const a = norm(actual);
  return alts(pattern).some((p) => {
    const n = norm(p);
    return n.length > 0 && (a === n || a.includes(n) || (a.length >= 4 && n.includes(a)));
  });
}
const exact = (actual: string, pattern: string) => alts(pattern).includes(actual.toLowerCase());

/** Hue family of a hex colour (light-mode tokens). */
export function hueOf(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return "unknown";
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x!, 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.15 || d < 0.08) return "gray";
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 345) return "red";
  if (h < 40) return "orange";
  if (h < 65) return "yellow";
  if (h < 160) return "green";
  if (h < 195) return "teal";
  if (h < 255) return "blue";
  if (h < 300) return "purple";
  return "pink";
}

function roleName(spec: Spec, id: string): string {
  return spec.requirements.roles.find((r) => r.id === id)?.name ?? "";
}
function pageName(spec: Spec, id: string): string {
  return spec.frontend.pages.find((p) => p.id === id)?.name ?? "";
}

function hasPermission(spec: Spec, pattern: string): boolean {
  const [role = "", action = "", resource = ""] = pattern.split(":");
  return spec.backend.permissions.some(
    (p) => nameMatches(roleName(spec, p.roleId), role) && p.actions.some((a) => exact(a, action)) && nameMatches(p.resource, resource),
  );
}

function hasEndpoint(spec: Spec, pattern: string): boolean {
  const [method = "", resource = ""] = pattern.trim().split(/\s+/);
  return spec.backend.endpoints.some(
    (e) =>
      exact(e.method, method) && alts(resource).some((r) => e.path.toLowerCase().includes(r) || nameMatches(e.resource, r)),
  );
}

/** Scores the spec after the draft. `after` is null when the draft failed. */
export function scoreModuleCase(e: ModuleExpectations, after: Spec | null, ops: readonly SpecOp[]): Check[] {
  const checks: Check[] = [];
  const add = (label: string, pass: (s: Spec) => boolean) => checks.push({ label, pass: !!after && pass(after) });
  const kinds = new Set(ops.map((o) => o.op));

  if (e.noOps) checks.push({ label: "no ops proposed", pass: !!after && ops.length === 0 });
  for (const k of e.ops ?? []) checks.push({ label: `op ${k}`, pass: kinds.has(k as SpecOp["op"]) });

  const r = (s: Spec) => s.requirements;
  if (e.appName) add(`app name ${e.appName}`, (s) => nameMatches(r(s).appName, e.appName!));
  for (const f of e.features ?? []) add(`feature ${f}`, (s) => r(s).features.some((x) => nameMatches(x.name, f)));
  for (const f of e.absentFeatures ?? []) add(`no feature ${f}`, (s) => !r(s).features.some((x) => nameMatches(x.name, f)));
  for (const fp of e.featurePriority ?? []) {
    const [f = "", p = ""] = fp.split("=");
    add(`feature ${f} is ${p}`, (s) => r(s).features.some((x) => nameMatches(x.name, f) && x.priority === p));
  }
  for (const x of e.roles ?? []) add(`role ${x}`, (s) => r(s).roles.some((y) => nameMatches(y.name, x)));
  for (const x of e.absentRoles ?? []) add(`no role ${x}`, (s) => !r(s).roles.some((y) => nameMatches(y.name, x)));
  if (e.minFeatures !== undefined) add(`≥${e.minFeatures} features`, (s) => r(s).features.length >= e.minFeatures!);
  if (e.minStories !== undefined) add(`≥${e.minStories} stories`, (s) => r(s).stories.length >= e.minStories!);
  for (const n of e.notes ?? []) add(`note ${n}`, (s) => r(s).notes.some((x) => x.category === n));

  const b = (s: Spec) => s.backend;
  if (e.stack) add(`stack ${e.stack}`, (s) => exact(b(s).stack, e.stack!));
  if (e.auth) add(`auth ${e.auth}`, (s) => exact(b(s).auth.strategy, e.auth!));
  for (const p of e.oauthProviders ?? []) add(`oauth ${p}`, (s) => b(s).auth.providers.some((x) => exact(x, p)));
  for (const x of e.endpoints ?? []) add(`endpoint ${x}`, (s) => hasEndpoint(s, x));
  for (const x of e.absentEndpoints ?? []) add(`no endpoint ${x}`, (s) => !hasEndpoint(s, x));
  if (e.minEndpoints !== undefined) add(`≥${e.minEndpoints} endpoints`, (s) => b(s).endpoints.length >= e.minEndpoints!);
  for (const x of e.permissions ?? []) add(`permission ${x}`, (s) => hasPermission(s, x));
  for (const x of e.absentPermissions ?? []) add(`no permission ${x}`, (s) => !hasPermission(s, x));
  for (const x of e.jobs ?? []) add(`job ${x}`, (s) => b(s).jobs.some((j) => nameMatches(j.name, x) || nameMatches(j.description, x)));
  for (const js of e.jobSchedules ?? []) {
    const [j = "", cron = ""] = js.split("=");
    add(`job ${j} at ${cron}`, (s) =>
      b(s).jobs.some((x) => (nameMatches(x.name, j) || nameMatches(x.description, j)) && x.schedule.trim().startsWith(cron)),
    );
  }
  for (const x of e.envVars ?? []) add(`env ${x}`, (s) => b(s).envVars.some((v) => exact(v.name, x)));

  const f = (s: Spec) => s.frontend;
  if (e.framework) add(`framework ${e.framework}`, (s) => exact(f(s).framework, e.framework!));
  for (const x of e.pages ?? []) add(`page ${x}`, (s) => f(s).pages.some((p) => nameMatches(p.name, x)));
  for (const x of e.absentPages ?? []) add(`no page ${x}`, (s) => !f(s).pages.some((p) => nameMatches(p.name, x)));
  if (e.minPages !== undefined) add(`≥${e.minPages} pages`, (s) => f(s).pages.length >= e.minPages!);
  for (const x of e.menu ?? []) add(`menu has ${x}`, (s) => f(s).navigation.menu.some((id) => nameMatches(pageName(s, id), x)));
  for (const x of e.links ?? []) {
    const [from = "", to = ""] = x.split("->");
    add(`link ${x}`, (s) =>
      f(s).navigation.links.some((l) => nameMatches(pageName(s, l.from), from) && nameMatches(pageName(s, l.to), to)),
    );
  }
  for (const x of e.pageRoles ?? []) {
    const [page = "", role = ""] = x.split(":");
    add(`page ${page} for ${role}`, (s) =>
      f(s).pages.some((p) => nameMatches(p.name, page) && p.roles.some((id) => nameMatches(roleName(s, id), role))),
    );
  }

  const d = (s: Spec) => s.design;
  if (e.preset) add(`preset ${e.preset}`, (s) => exact(d(s).presetId ?? "", e.preset!));
  for (const x of e.colors ?? []) {
    const [token = "", hue = ""] = x.split(":");
    add(`${token} is ${hue}`, (s) => alts(hue).includes(hueOf((d(s).colors.light as Record<string, string>)[token] ?? "")));
  }
  if (e.headingFont) add(`heading ${e.headingFont}`, (s) => exact(d(s).typography.heading, e.headingFont!));
  if (e.bodyFont) add(`body ${e.bodyFont}`, (s) => exact(d(s).typography.body, e.bodyFont!));
  if (e.radiusAtLeast !== undefined) add(`radius ≥ ${e.radiusAtLeast}`, (s) => d(s).radius >= e.radiusAtLeast!);
  if (e.radiusAtMost !== undefined) add(`radius ≤ ${e.radiusAtMost}`, (s) => d(s).radius <= e.radiusAtMost!);
  if (e.density) add(`density ${e.density}`, (s) => exact(d(s).density, e.density!));
  if (e.contrastOk)
    add("contrast passes", (s) =>
      (["light", "dark"] as const).every((m) => contrastChecks(d(s).colors[m]).every((c) => c.ratio >= c.min)),
    );
  return checks;
}
