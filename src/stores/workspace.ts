import { create } from "zustand";
import { persist } from "zustand/middleware";
import { guardedLocalStorage } from "@/lib/storage";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { ModuleId } from "@/core/modules/common";
import { applySpecOps, batchModule, specOpsSchema } from "@/core/ops/spec";
import type { SpecApplyResult, SpecOp } from "@/core/ops/spec";
import { migrateExtras } from "@/core/spec/migrate";
import { emptyExtras, joinSpec, splitSpec } from "@/core/spec/types";
import type { SpecExtras } from "@/core/spec/types";
import type { WorkspaceRole } from "@/lib/project-api";
import { schemaSchema } from "@/core/schema/zod";
import type { Dialect, Id, Schema } from "@/core/schema/types";
import { validateSchema } from "@/core/schema/validate";
import type { SchemaIssue } from "@/core/schema/validate";
import type { Positions } from "@/lib/graph";
import { starterSchema } from "@/lib/starter";
import { appendVersion, initialVersion } from "@/lib/versions";
import type { Version, VersionSource } from "@/lib/versions";
import { deepEqual } from "@/core/util";

/**
 * Workspace store. The project spec is the single source of truth: `schema`
 * is its database section (canvas, inspector, code view and chat derive from
 * it) and `extras` holds every other section. Every edit is a batch of spec
 * ops run through `applySpecOps`, so manual and AI edits in every module
 * share validation and one undo history. Positions are layout only: never part
 * of history or versions.
 */

export type Selection =
  | { kind: "table"; id: Id; columnId?: Id }
  | { kind: "enum"; id: Id }
  | null;

export interface HistoryEntry {
  schema: Schema;
  extras: SpecExtras;
  label: string;
  ops: SpecOp[];
  /** Module the step changed (shown in the history list). */
  module?: ModuleId | "mixed" | null;
}

const HISTORY_LIMIT = 100;
/** Empty non-database sections; declared before the store, which reads it on creation. */
const INITIAL_EXTRAS = emptyExtras();

export interface WorkspaceState {
  /** Server project being edited, or null for the local /try workspace. */
  projectId: string | null;
  projectName: string;
  schema: Schema;
  /** Every spec section except the database. */
  extras: SpecExtras;
  /** The user's role in the project's workspace ("owner" in the local /try workspace). */
  role: WorkspaceRole;
  positions: Positions;
  past: HistoryEntry[];
  future: HistoryEntry[];
  selection: Selection;
  collapseJunctions: boolean;
  /** Incremented to ask the canvas to re-run auto-layout. */
  layoutRequest: number;
  /** Named, persistent checkpoints (newest last). */
  versions: Version[];

  /** Applies a batch of spec ops (any module) as one undoable step. Returns the result for error display. */
  dispatch: (ops: SpecOp[], label: string) => SpecApplyResult;
  undo: () => void;
  redo: () => void;
  select: (selection: Selection) => void;
  setPositions: (positions: Positions) => void;
  setProjectName: (name: string) => void;
  /** Switches dialect if the schema is valid in it; otherwise returns the issues. */
  setDialect: (dialect: Dialect) => SchemaIssue[];
  toggleCollapseJunctions: () => void;
  requestLayout: () => void;
  reset: (schema: Schema, projectName?: string, extras?: SpecExtras) => void;
  /** Checkpoints the current spec. No-op when nothing changed since the latest version. */
  saveVersion: (label: string, source?: VersionSource, ops?: SpecOp[]) => void;
  /** Restores a version as one undoable step and records it as a new version. */
  restoreVersion: (n: number) => void;
  /** Replaces the whole schema (import) as one undoable step, records a version and re-lays out. */
  replaceSchema: (schema: Schema, label: string, source?: VersionSource) => void;
  /** Switches to a server project (fresh history; nothing is written to localStorage). */
  loadProject: (p: {
    id: string;
    name: string;
    schema: Schema;
    extras: SpecExtras;
    role: WorkspaceRole;
    positions: Positions;
    versions: Version[];
  }) => void;
  /** Leaves project mode (before showing the local /try workspace). */
  detachProject: () => void;
  /** Takes a spec computed by the server as one undoable step, without a local version. */
  adoptSchema: (schema: Schema, label: string, extras?: SpecExtras) => void;
  setVersions: (versions: Version[]) => void;
}

/** Drops a selection whose entity no longer exists. */
function validSelection(schema: Schema, sel: Selection): Selection {
  if (!sel) return null;
  if (sel.kind === "enum") return schema.enums.some((e) => e.id === sel.id) ? sel : null;
  const t = schema.tables.find((t) => t.id === sel.id);
  if (!t) return null;
  if (sel.columnId && !t.columns.some((c) => c.id === sel.columnId))
    return { kind: "table", id: sel.id };
  return sel;
}

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      projectId: null,
      projectName: "Untitled schema",
      schema: starterSchema(),
      extras: INITIAL_EXTRAS,
      role: "owner",
      positions: {},
      past: [],
      future: [],
      selection: null,
      collapseJunctions: false,
      layoutRequest: 0,
      versions: [initialVersion(starterSchema(), Date.now(), INITIAL_EXTRAS)],

      dispatch: (ops, label) => {
        const { schema, extras, past, selection } = get();
        const result = applySpecOps(joinSpec(schema, extras), ops);
        if (result.ok) {
          const next = splitSpec(result.spec);
          if (next.schema !== schema || changedExtras(extras, next.extras))
            set({
              schema: next.schema,
              extras: changedExtras(extras, next.extras) ? next.extras : extras,
              past: [...past, { schema, extras, label, ops, module: batchModule(ops) }].slice(-HISTORY_LIMIT),
              future: [],
              selection: validSelection(next.schema, selection),
            });
        }
        return result;
      },

      undo: () => {
        const { past, future, schema, extras, selection } = get();
        const prev = past.at(-1);
        if (!prev) return;
        set({
          schema: prev.schema,
          extras: prev.extras,
          past: past.slice(0, -1),
          future: [{ schema, extras, label: prev.label, ops: prev.ops, module: prev.module }, ...future],
          selection: validSelection(prev.schema, selection),
        });
      },

      redo: () => {
        const { past, future, schema, extras, selection } = get();
        const next = future[0];
        if (!next) return;
        set({
          schema: next.schema,
          extras: next.extras,
          past: [...past, { schema, extras, label: next.label, ops: next.ops, module: next.module }],
          future: future.slice(1),
          selection: validSelection(next.schema, selection),
        });
      },

      select: (selection) => set({ selection }),
      setPositions: (positions) => set({ positions }),
      setProjectName: (projectName) => set({ projectName }),

      setDialect: (dialect) => {
        const { schema, extras, past } = get();
        if (dialect === schema.dialect) return [];
        const next = { ...schema, dialect };
        const issues = validateSchema(next);
        if (issues.length === 0)
          set({
            schema: next,
            past: [
              ...past,
              { schema, extras, label: `Switch dialect to ${dialect}`, ops: [], module: "database" as const },
            ].slice(-HISTORY_LIMIT),
            future: [],
          });
        return issues;
      },

      toggleCollapseJunctions: () => set((s) => ({ collapseJunctions: !s.collapseJunctions })),
      requestLayout: () => set((s) => ({ layoutRequest: s.layoutRequest + 1 })),
      reset: (schema, projectName, extras = emptyExtras()) =>
        set({
          schema,
          extras,
          positions: {},
          past: [],
          future: [],
          selection: null,
          versions: [initialVersion(schema, Date.now(), extras)],
          ...(projectName ? { projectName } : {}),
        }),

      saveVersion: (label, source = "manual", ops = []) =>
        set((s) => ({
          versions: appendVersion(s.versions, {
            schema: s.schema,
            spec: s.extras,
            label,
            source,
            ops,
            module: batchModule(ops),
          }),
        })),

      restoreVersion: (n) => {
        const { versions, schema, extras, past, selection } = get();
        const v = versions.find((x) => x.n === n);
        if (!v) return;
        const vExtras = v.spec ?? emptyExtras();
        if (v.schema === schema && vExtras === extras) return;
        const label = `Restore v${n}`;
        set({
          schema: v.schema,
          extras: vExtras,
          past: [...past, { schema, extras, label, ops: [], module: "mixed" as const }].slice(-HISTORY_LIMIT),
          future: [],
          selection: validSelection(v.schema, selection),
          versions: appendVersion(versions, {
            schema: v.schema,
            spec: vExtras,
            label: `Restored v${n}: ${v.label}`,
            source: "restore",
          }),
        });
      },

      loadProject: ({ id, name, schema, extras, role, positions, versions }) => {
        const list = shareLatest(versions, schema, extras);
        set((s) => ({
          projectId: id,
          extras,
          role,
          projectName: name,
          schema,
          positions,
          past: [],
          future: [],
          selection: null,
          versions: list.length ? list : [initialVersion(schema)],
          layoutRequest: Object.keys(positions).length ? s.layoutRequest : s.layoutRequest + 1,
        }));
      },

      detachProject: () => {
        if (get().projectId === null) return;
        const schema = starterSchema();
        const extras = emptyExtras();
        set({
          projectId: null,
          projectName: "Untitled schema",
          schema,
          extras,
          role: "owner",
          positions: {},
          past: [],
          future: [],
          selection: null,
          versions: [initialVersion(schema, Date.now(), extras)],
        });
      },

      adoptSchema: (next, label, nextExtras) => {
        const { schema, extras, past, selection } = get();
        const keepExtras = !nextExtras || deepEqual(nextExtras, extras);
        if (next === schema && keepExtras) return;
        set({
          schema: next,
          extras: keepExtras ? extras : nextExtras,
          past: [...past, { schema, extras, label, ops: [] }].slice(-HISTORY_LIMIT),
          future: [],
          selection: validSelection(next, selection),
        });
      },

      setVersions: (versions) => set({ versions }),

      replaceSchema: (next, label, source = "import") => {
        const { schema, extras, past, versions, layoutRequest } = get();
        set({
          schema: next,
          past: [...past, { schema, extras, label, ops: [], module: "database" as const }].slice(-HISTORY_LIMIT),
          future: [],
          selection: null,
          versions: appendVersion(versions, { schema: next, spec: extras, label, source, module: "database" }),
          layoutRequest: layoutRequest + 1,
        });
      },
    }),
    {
      name: STORAGE_KEYS.tryWorkspace,
      version: 1,
      // Server projects are never written to localStorage (that's the /try workspace).
      storage: guardedLocalStorage(
        (): boolean => useWorkspace.persist.hasHydrated() && useWorkspace.getState().projectId === null,
      ),
      skipHydration: true,
      partialize: (s) => ({
        projectName: s.projectName,
        schema: s.schema,
        extras: s.extras,
        positions: s.positions,
        collapseJunctions: s.collapseJunctions,
        versions: s.versions,
      }),
      // Never trust persisted data: fall back to the starter on any mismatch.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<WorkspaceState>;
        const parsed = schemaSchema.safeParse(p.schema);
        if (!parsed.success) return current;
        // /try work saved before modules existed has no extras: start them empty.
        const extras = migrateExtras(p.extras).value;
        return {
          ...current,
          projectId: null,
          role: "owner" as const,
          schema: parsed.data,
          extras,
          projectName: typeof p.projectName === "string" ? p.projectName : current.projectName,
          positions: p.positions && typeof p.positions === "object" ? p.positions : {},
          collapseJunctions: Boolean(p.collapseJunctions),
          versions: restoreVersions(p.versions, parsed.data, extras),
        };
      },
    },
  ),
);

/** True when any non-database section changed (by identity). */
function changedExtras(a: SpecExtras, b: SpecExtras): boolean {
  return (
    a.requirements !== b.requirements ||
    a.tableTags !== b.tableTags ||
    a.backend !== b.backend ||
    a.frontend !== b.frontend ||
    a.design !== b.design
  );
}

/**
 * Every version carries its spec sections; the latest one shares references
 * with the live state when equal, so "unsaved changes" is an identity check.
 */
function shareLatest(versions: Version[], schema: Schema, extras: SpecExtras): Version[] {
  const list = versions.map((v) => (v.spec ? v : { ...v, spec: emptyExtras() }));
  const latest = list.at(-1);
  if (!latest) return list;
  const sameSchema = deepEqual(latest.schema, schema);
  const sameExtras = deepEqual(latest.spec, extras);
  if (!sameSchema && !sameExtras) return list;
  list[list.length - 1] = {
    ...latest,
    ...(sameSchema ? { schema } : {}),
    ...(sameExtras ? { spec: extras } : {}),
  };
  return list;
}

/** Validates persisted versions; keeps reference equality with the live spec when unchanged. */
function restoreVersions(raw: unknown, schema: Schema, extras: SpecExtras): Version[] {
  const list = Array.isArray(raw) ? raw : [];
  const versions: Version[] = [];
  for (const v of list) {
    const parsed = schemaSchema.safeParse((v as Version | null)?.schema);
    const ops = specOpsSchema.safeParse((v as Version).ops ?? []);
    if (!parsed.success || !ops.success || typeof (v as Version).n !== "number") continue;
    versions.push({
      n: (v as Version).n,
      label: String((v as Version).label ?? ""),
      source: (v as Version).source ?? "manual",
      createdAt: Number((v as Version).createdAt) || Date.now(),
      schema: parsed.data,
      spec: migrateExtras((v as Version).spec).value,
      ...((v as Version).module ? { module: (v as Version).module } : {}),
      ops: ops.data,
    });
  }
  if (versions.length === 0) return [initialVersion(schema, Date.now(), extras)];
  return shareLatest(versions, schema, extras);
}

export const selectHasUnsavedChanges = (s: WorkspaceState) => {
  const latest = s.versions.at(-1);
  return latest?.schema !== s.schema || latest?.spec !== s.extras;
};
export const selectCanUndo = (s: WorkspaceState) => s.past.length > 0;
export const selectCanRedo = (s: WorkspaceState) => s.future.length > 0;
