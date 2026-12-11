import type { ModuleId } from "../modules/common";
import { defaultDesign } from "../modules/design/schema";
import { deepEqual } from "../util";
import type { Spec } from "./types";

/**
 * Module progress, shown in the editor's module bar and on dashboard cards.
 * Deterministic and cheap: it only counts what is there.
 *
 *   empty   → nothing in the module yet
 *   started → some content, but the minimum for a usable blueprint is missing
 *   done    → the minimum is there (issues are reported separately)
 */

export type ModuleStatus = "empty" | "started" | "done";

export interface ModuleProgress {
  status: ModuleStatus;
  /** Short summary, e.g. "4 features · 2 roles". */
  detail: string;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function moduleProgress(spec: Spec): Record<ModuleId, ModuleProgress> {
  const r = spec.requirements;
  const mvp = r.features.filter((f) => f.priority === "mvp").length;
  const reqEmpty = !r.appName && !r.pitch && r.features.length === 0 && r.roles.length === 0;
  const requirements: ModuleProgress = {
    status: reqEmpty ? "empty" : r.appName && mvp > 0 && r.roles.length > 0 && r.stories.length > 0 ? "done" : "started",
    detail: reqEmpty ? "Describe your app" : `${plural(r.features.length, "feature")} · ${plural(r.roles.length, "role")}`,
  };

  const tables = spec.database.tables;
  const database: ModuleProgress = {
    status: tables.length === 0 ? "empty" : tables.every((t) => t.primaryKey.length > 0) ? "done" : "started",
    detail: tables.length === 0 ? "No tables yet" : `${plural(tables.length, "table")} · ${plural(spec.database.relations.length, "relation")}`,
  };

  const b = spec.backend;
  const backend: ModuleProgress = {
    status: b.endpoints.length === 0 ? "empty" : b.endpoints.every((e) => e.tables.length > 0 || e.summary) ? "done" : "started",
    detail: b.endpoints.length === 0 ? "No endpoints yet" : `${plural(b.endpoints.length, "endpoint")} · ${plural(b.jobs.length, "job")}`,
  };

  const f = spec.frontend;
  const frontend: ModuleProgress = {
    status: f.pages.length === 0 ? "empty" : f.navigation.menu.length > 0 ? "done" : "started",
    detail: f.pages.length === 0 ? "No pages yet" : `${plural(f.pages.length, "page")} · ${plural(f.layouts.length, "layout")}`,
  };

  const d = spec.design;
  const untouched = d.presetId === null && deepEqual(d, defaultDesign());
  const design: ModuleProgress = {
    status: untouched ? "empty" : "done",
    detail: untouched ? "Default theme" : d.presetId ? `Preset: ${d.presetId}` : "Custom theme",
  };

  return { requirements, database, backend, frontend, design };
}

/** Share of modules that are done (0–100), for dashboard cards. */
export function blueprintCompletion(progress: Record<ModuleId, ModuleProgress>): number {
  const all = Object.values(progress);
  return Math.round((all.filter((p) => p.status === "done").length / all.length) * 100);
}
