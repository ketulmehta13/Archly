import type { SpecIssue } from "../../spec/issues";
import type { Complexity, Requirements } from "./schema";

/**
 * Requirements validator: gaps that make the blueprint weaker, never hard
 * errors (an early draft is allowed to be incomplete).
 */

/** Rough build effort per feature, in developer-days. */
export const COMPLEXITY_DAYS: Record<Complexity, number> = { small: 2, medium: 5, large: 10 };

export const COMPLEXITY_LABEL: Record<Complexity, string> = { small: "Small", medium: "Medium", large: "Large" };

export interface Estimate {
  mvpDays: number;
  totalDays: number;
  /** MVP weeks for one developer, rounded up. */
  mvpWeeks: number;
}

export function estimate(r: Requirements): Estimate {
  const days = (features: Requirements["features"]) =>
    features.reduce((sum, f) => sum + COMPLEXITY_DAYS[f.complexity], 0);
  const mvpDays = days(r.features.filter((f) => f.priority === "mvp"));
  return { mvpDays, totalDays: days(r.features), mvpWeeks: Math.ceil(mvpDays / 5) };
}

/** More MVP features than this usually means the MVP is not minimal. */
export const MVP_FEATURE_LIMIT = 12;

export function validateRequirements(r: Requirements): SpecIssue[] {
  const issues: SpecIssue[] = [];
  const add = (issue: Omit<SpecIssue, "module">) => issues.push({ module: "requirements", ...issue });
  const empty = !r.appName && r.features.length === 0 && r.roles.length === 0;
  if (empty) return issues;

  if (!r.appName)
    add({
      id: "req:no-app-name",
      rule: "no-app-name",
      severity: "warning",
      title: "The app has no name",
      message: "Give the app a name: it is used in the generated code, docs and design preview.",
      aiPrompt: "Suggest a short name and a one-line pitch for this app.",
    });
  if (!r.pitch)
    add({
      id: "req:no-pitch",
      rule: "no-pitch",
      severity: "info",
      title: "No one-line pitch",
      message: "A one-line pitch keeps every module's AI focused on what the app is for.",
      aiPrompt: "Write a one-line pitch for this app.",
    });
  if (r.roles.length === 0)
    add({
      id: "req:no-roles",
      rule: "no-roles",
      severity: "warning",
      title: "No user roles",
      message: "Add at least one role (who uses the app). Roles drive permissions, pages and stories.",
      aiPrompt: "Add the user roles this app needs.",
    });

  const mvp = r.features.filter((f) => f.priority === "mvp");
  if (r.features.length > 0 && mvp.length === 0)
    add({
      id: "req:no-mvp",
      rule: "no-mvp",
      severity: "warning",
      title: "No MVP features",
      message: "Mark the features the first release cannot ship without as MVP.",
    });
  if (mvp.length > MVP_FEATURE_LIMIT)
    add({
      id: "req:big-mvp",
      rule: "big-mvp",
      severity: "info",
      title: "Large MVP",
      message: `${mvp.length} MVP features (about ${estimate(r).mvpWeeks} weeks for one developer). Consider moving some to later.`,
    });

  for (const f of mvp)
    if (!r.stories.some((s) => s.featureId === f.id))
      add({
        id: `req:feature-no-story:${f.id}`,
        rule: "feature-no-story",
        severity: "info",
        title: "MVP feature without a story",
        message: `'${f.name}' has no user story, so it is unclear who needs it and why.`,
        target: { kind: "feature", id: f.id },
        aiPrompt: `Write user stories for the feature '${f.name}'.`,
      });

  for (const role of r.roles)
    if (!r.stories.some((s) => s.roleId === role.id))
      add({
        id: `req:role-no-story:${role.id}`,
        rule: "role-no-story",
        severity: "info",
        title: "Role without a story",
        message: `Nothing says what '${role.name}' does in the app. Add a story or remove the role.`,
        target: { kind: "role", id: role.id },
        aiPrompt: `Write user stories for the role '${role.name}'.`,
      });

  for (const s of r.stories)
    if (s.featureId === null)
      add({
        id: `req:story-no-feature:${s.id}`,
        rule: "story-no-feature",
        severity: "info",
        title: "Story not linked to a feature",
        message: `"I want to ${s.want}" is not linked to a feature.`,
        target: { kind: "story", id: s.id },
      });

  return issues;
}
