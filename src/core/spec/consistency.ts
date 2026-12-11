import { LINT_RULES, lintSchema } from "../lint";
import { MODULE_IDS } from "../modules/common";
import type { ModuleId } from "../modules/common";
import { suggestTableTags } from "../modules/database/tags";
import { validateModule } from "../modules/validators";
import { junctionInfo } from "../schema/cardinality";
import type { IssueSeverity, SpecIssue } from "./issues";
import { sortIssues } from "./issues";
import { moduleProgress } from "./progress";
import type { ModuleStatus } from "./progress";
import type { Spec } from "./types";

/**
 * The consistency engine: every module's validator, the database lint, and
 * checks that span modules (an MVP feature must reach the database, the API
 * and a screen; every role must be able to do something). Deterministic, so
 * the Health panel, the module bar and the export step always agree.
 */

/** Database lint findings in the shared issue shape (fixes are plain schema ops). */
function databaseIssues(spec: Spec): SpecIssue[] {
  return lintSchema(spec.database).map((l) => ({
    id: `db:${l.id}`,
    module: "database" as const,
    rule: l.rule,
    severity: l.severity,
    title: LINT_RULES[l.rule].title,
    message: l.message,
    target: { kind: "table", id: l.tableId },
    ...(l.fix ? { fix: l.fix } : {}),
    aiPrompt: l.aiPrompt,
  }));
}

/** Checks that need more than one module. */
export function crossModuleIssues(spec: Spec): SpecIssue[] {
  const issues: SpecIssue[] = [];
  const { features, roles } = spec.requirements;
  const { tables } = spec.database;
  const { endpoints, permissions, jobs } = spec.backend;
  const { pages } = spec.frontend;
  const mvp = features.filter((f) => f.priority === "mvp");
  const tagged = (featureId: string) =>
    tables.filter((t) => spec.tableTags[t.id]?.features.includes(featureId) && !junctionInfo(spec.database, t));

  // Endpoints and pages are what makes a feature real, so only judge them once the module has started.
  const endpointsFor = (tableIds: Set<string>) => endpoints.filter((e) => e.tables.some((t) => tableIds.has(t)));
  const tagOps = suggestTableTags(spec);

  for (const f of mvp) {
    const ftables = tagged(f.id);
    if (tables.length > 0 && ftables.length === 0) {
      const ops = tagOps.filter((op) => op.features?.includes(f.name));
      issues.push({
        id: `x:feature-no-table:${f.id}`,
        module: "database",
        rule: "feature-no-table",
        severity: "warning",
        title: "MVP feature without data",
        message: `No table is linked to “${f.name}”. Link the tables it stores data in, or add them.`,
        target: { kind: "feature", id: f.id },
        ...(ops.length ? { fix: { label: "Link matching tables", ops } } : {}),
        aiPrompt: `Add or link the tables needed for the MVP feature "${f.name}" and tag them with it.`,
      });
      continue;
    }
    if (ftables.length === 0) continue;
    const ids = new Set(ftables.map((t) => t.id));
    const api = endpointsFor(ids);
    if (endpoints.length > 0 && api.length === 0 && !jobs.some((j) => j.tables.some((t) => ids.has(t)))) {
      issues.push({
        id: `x:feature-no-endpoint:${f.id}`,
        module: "backend",
        rule: "feature-no-endpoint",
        severity: "warning",
        title: "MVP feature without an API",
        message: `No endpoint reads or writes the tables of “${f.name}” (${ftables.map((t) => t.name).join(", ")}).`,
        target: { kind: "feature", id: f.id },
        aiPrompt: `Add the endpoints the MVP feature "${f.name}" needs for ${ftables.map((t) => t.name).join(", ")}.`,
      });
      continue;
    }
    const apiIds = new Set(api.map((e) => e.id));
    if (pages.length > 0 && api.length > 0 && !pages.some((p) => p.data.some((d) => apiIds.has(d.endpointId)))) {
      issues.push({
        id: `x:feature-no-page:${f.id}`,
        module: "frontend",
        rule: "feature-no-page",
        severity: "warning",
        title: "MVP feature without a screen",
        message: `No page loads data for “${f.name}”, so users can't reach it.`,
        target: { kind: "feature", id: f.id },
        aiPrompt: `Add a page for the MVP feature "${f.name}" that uses ${api
          .slice(0, 3)
          .map((e) => `${e.method} ${e.path}`)
          .join(", ")}.`,
      });
    }
  }

  // A role is only stranded when access is spelled out somewhere and never mentions it.
  const explicit = endpoints.some((e) => e.roles.length > 0) || permissions.length > 0 || pages.some((p) => p.roles.length > 0);
  if (explicit && roles.length > 1)
    for (const role of roles) {
      const used =
        endpoints.some((e) => e.roles.includes(role.id)) ||
        permissions.some((p) => p.roleId === role.id) ||
        pages.some((p) => p.roles.includes(role.id));
      if (!used)
        issues.push({
          id: `x:role-no-access:${role.id}`,
          module: "backend",
          rule: "role-no-access",
          severity: "warning",
          title: "Role can't do anything",
          message: `“${role.name}” is not allowed on any endpoint or page, while other roles are.`,
          target: { kind: "role", id: role.id },
          aiPrompt: `Give the role "${role.name}" the endpoints and permissions it needs.`,
        });
    }

  return issues;
}

/** Every open issue of the spec, deduplicated by id and sorted by severity. */
export function checkSpec(spec: Spec): SpecIssue[] {
  const all = [
    ...databaseIssues(spec),
    ...MODULE_IDS.filter((m) => m !== "database").flatMap((m) => validateModule(m, spec)),
    ...crossModuleIssues(spec),
  ];
  const seen = new Set<string>();
  return sortIssues(all.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true))));
}

// --- Health score ----------------------------------------------------------

export const PENALTY: Record<IssueSeverity, number> = { error: 12, warning: 4, info: 1 };
const COMPLETION: Record<ModuleStatus, number> = { empty: 0, started: 50, done: 100 };

export interface ModuleHealth {
  module: ModuleId;
  status: ModuleStatus;
  /** 0–100. An empty module scores 0: there is nothing to build from. */
  score: number;
  issues: number;
}

export interface Health {
  /** 0–100: the average of the module scores. */
  score: number;
  grade: "ready" | "good" | "needs-work" | "starting";
  label: string;
  modules: ModuleHealth[];
  counts: Record<IssueSeverity, number>;
  issues: SpecIssue[];
}

export const GRADE_LABEL: Record<Health["grade"], string> = {
  ready: "Ready to build",
  good: "Good",
  "needs-work": "Needs work",
  starting: "Getting started",
};

export function gradeOf(score: number): Health["grade"] {
  return score >= 85 ? "ready" : score >= 65 ? "good" : score >= 40 ? "needs-work" : "starting";
}

/**
 * Each module: 40% how complete it is, 60% how clean it is (100 minus issue
 * penalties, floored at 0). The design module has defaults, so it is judged
 * on its issues alone once touched.
 */
export function specHealth(spec: Spec, issues: SpecIssue[] = checkSpec(spec)): Health {
  const progress = moduleProgress(spec);
  const modules = MODULE_IDS.map((module): ModuleHealth => {
    const own = issues.filter((i) => i.module === module);
    const status = progress[module].status;
    const quality = Math.max(0, 100 - own.reduce((n, i) => n + PENALTY[i.severity], 0));
    const score = status === "empty" ? 0 : Math.round(0.4 * COMPLETION[status] + 0.6 * quality);
    return { module, status, score, issues: own.filter((i) => i.severity !== "info").length };
  });
  const score = Math.round(modules.reduce((n, m) => n + m.score, 0) / modules.length);
  const grade = gradeOf(score);
  const counts = { error: 0, warning: 0, info: 0 };
  for (const i of issues) counts[i.severity]++;
  return { score, grade, label: GRADE_LABEL[grade], modules, counts, issues };
}
