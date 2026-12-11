import { create } from "zustand";
import { persist } from "zustand/middleware";
import { guardedLocalStorage } from "@/lib/storage";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { applyOps } from "@/core/ops/apply";
import type { ApplyResult } from "@/core/ops/apply";
import { opsSchema } from "@/core/ops/types";
import type { Op } from "@/core/ops/types";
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
 * Workspace store. The schema JSON is the single source of truth: canvas,
 * inspector, code view and chat all derive from it. Every edit is a batch of
 * ops run through `applyOps`, so manual and AI edits share validation and
 * history. Positions are layout only: never part of history or versions.
 */

export type Selection =
  | { kind: "table"; id: Id; columnId?: Id }
  | { kind: "enum"; id: Id }
  | null;

export interface HistoryEntry {
  schema: Schema;
  label: string;
  ops: Op[];
}

const HISTORY_LIMIT = 100;

export interface WorkspaceState {
  /** Server project being edited, or null for the local /try workspace. */
  projectId: string | null;
  projectName: string;
  schema: Schema;
  positions: Positions;
  past: HistoryEntry[];
  future: HistoryEntry[];
  selection: Selection;
  collapseJunctions: boolean;
  /** Incremented to ask the canvas to re-run auto-layout. */
  layoutRequest: number;
  /** Named, persistent checkpoints (newest last). */
  versions: Version[];

  /** Applies a batch of ops as one undoable step. Returns the result for error display. */
  dispatch: (ops: Op[], label: string) => ApplyResult;
  undo: () => void;
  redo: () => void;
  select: (selection: Selection) => void;
  setPositions: (positions: Positions) => void;
  setProjectName: (name: string) => void;
  /** Switches dialect if the schema is valid in it; otherwise returns the issues. */
  setDialect: (dialect: Dialect) => SchemaIssue[];
  toggleCollapseJunctions: () => void;
  requestLayout: () => void;
  reset: (schema: Schema, projectName?: string) => void;
  /** Checkpoints the current schema. No-op when nothing changed since the latest version. */
  saveVersion: (label: string, source?: VersionSource, ops?: Op[]) => void;
  /** Restores a version as one undoable step and records it as a new version. */
  restoreVersion: (n: number) => void;
  /** Replaces the whole schema (import) as one undoable step, records a version and re-lays out. */
  replaceSchema: (schema: Schema, label: string, source?: VersionSource) => void;
  /** Switches to a server project (fresh history; nothing is written to localStorage). */
  loadProject: (p: { id: string; name: string; schema: Schema; positions: Positions; versions: Version[] }) => void;
  /** Leaves project mode (before showing the local /try workspace). */
  detachProject: () => void;
  /** Takes a schema computed by the server as one undoable step, without a local version. */
  adoptSchema: (schema: Schema, label: string) => void;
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
      positions: {},
      past: [],
      future: [],
      selection: null,
      collapseJunctions: false,
      layoutRequest: 0,
      versions: [initialVersion(starterSchema())],

      dispatch: (ops, label) => {
        const { schema, past, selection } = get();
        const result = applyOps(schema, ops);
        if (result.ok && result.schema !== schema) {
          set({
            schema: result.schema,
            past: [...past, { schema, label, ops }].slice(-HISTORY_LIMIT),
            future: [],
            selection: validSelection(result.schema, selection),
          });
        }
        return result;
      },

      undo: () => {
        const { past, future, schema, selection } = get();
        const prev = past.at(-1);
        if (!prev) return;
        set({
          schema: prev.schema,
          past: past.slice(0, -1),
          future: [{ schema, label: prev.label, ops: prev.ops }, ...future],
          selection: validSelection(prev.schema, selection),
        });
      },

      redo: () => {
        const { past, future, schema, selection } = get();
        const next = future[0];
        if (!next) return;
        set({
          schema: next.schema,
          past: [...past, { schema, label: next.label, ops: next.ops }],
          future: future.slice(1),
          selection: validSelection(next.schema, selection),
        });
      },

      select: (selection) => set({ selection }),
      setPositions: (positions) => set({ positions }),
      setProjectName: (projectName) => set({ projectName }),

      setDialect: (dialect) => {
        const { schema, past } = get();
        if (dialect === schema.dialect) return [];
        const next = { ...schema, dialect };
        const issues = validateSchema(next);
        if (issues.length === 0)
          set({
            schema: next,
            past: [...past, { schema, label: `Switch dialect to ${dialect}`, ops: [] }].slice(
              -HISTORY_LIMIT,
            ),
            future: [],
          });
        return issues;
      },

      toggleCollapseJunctions: () => set((s) => ({ collapseJunctions: !s.collapseJunctions })),
      requestLayout: () => set((s) => ({ layoutRequest: s.layoutRequest + 1 })),
      reset: (schema, projectName) =>
        set({
          schema,
          positions: {},
          past: [],
          future: [],
          selection: null,
          versions: [initialVersion(schema)],
          ...(projectName ? { projectName } : {}),
        }),

      saveVersion: (label, source = "manual", ops = []) =>
        set((s) => ({ versions: appendVersion(s.versions, { schema: s.schema, label, source, ops }) })),

      restoreVersion: (n) => {
        const { versions, schema, past, selection } = get();
        const v = versions.find((x) => x.n === n);
        if (!v || v.schema === schema) return;
        const label = `Restore v${n}`;
        set({
          schema: v.schema,
          past: [...past, { schema, label, ops: [] }].slice(-HISTORY_LIMIT),
          future: [],
          selection: validSelection(v.schema, selection),
          versions: appendVersion(versions, { schema: v.schema, label: `Restored v${n}: ${v.label}`, source: "restore" }),
        });
      },

      loadProject: ({ id, name, schema, positions, versions }) => {
        const latest = versions.at(-1);
        // Share the reference so "unsaved changes" is a cheap identity check.
        const list =
          latest && deepEqual(latest.schema, schema) ? [...versions.slice(0, -1), { ...latest, schema }] : versions;
        set((s) => ({
          projectId: id,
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
        set({
          projectId: null,
          projectName: "Untitled schema",
          schema,
          positions: {},
          past: [],
          future: [],
          selection: null,
          versions: [initialVersion(schema)],
        });
      },

      adoptSchema: (next, label) => {
        const { schema, past, selection } = get();
        if (next === schema) return;
        set({
          schema: next,
          past: [...past, { schema, label, ops: [] }].slice(-HISTORY_LIMIT),
          future: [],
          selection: validSelection(next, selection),
        });
      },

      setVersions: (versions) => set({ versions }),

      replaceSchema: (next, label, source = "import") => {
        const { schema, past, versions, layoutRequest } = get();
        set({
          schema: next,
          past: [...past, { schema, label, ops: [] }].slice(-HISTORY_LIMIT),
          future: [],
          selection: null,
          versions: appendVersion(versions, { schema: next, label, source }),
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
        positions: s.positions,
        collapseJunctions: s.collapseJunctions,
        versions: s.versions,
      }),
      // Never trust persisted data: fall back to the starter on any mismatch.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<WorkspaceState>;
        const parsed = schemaSchema.safeParse(p.schema);
        if (!parsed.success) return current;
        return {
          ...current,
          projectId: null,
          schema: parsed.data,
          projectName: typeof p.projectName === "string" ? p.projectName : current.projectName,
          positions: p.positions && typeof p.positions === "object" ? p.positions : {},
          collapseJunctions: Boolean(p.collapseJunctions),
          versions: restoreVersions(p.versions, parsed.data),
        };
      },
    },
  ),
);

/** Validates persisted versions; keeps reference equality with the live schema when unchanged. */
function restoreVersions(raw: unknown, schema: Schema): Version[] {
  const list = Array.isArray(raw) ? raw : [];
  const versions: Version[] = [];
  for (const v of list) {
    const parsed = schemaSchema.safeParse((v as Version | null)?.schema);
    const ops = opsSchema.safeParse((v as Version).ops ?? []);
    if (!parsed.success || !ops.success || typeof (v as Version).n !== "number") continue;
    versions.push({
      n: (v as Version).n,
      label: String((v as Version).label ?? ""),
      source: (v as Version).source ?? "manual",
      createdAt: Number((v as Version).createdAt) || Date.now(),
      schema: parsed.data,
      ops: ops.data,
    });
  }
  if (versions.length === 0) return [initialVersion(schema)];
  const latest = versions.at(-1)!;
  if (deepEqual(latest.schema, schema)) versions[versions.length - 1] = { ...latest, schema };
  return versions;
}

export const selectHasUnsavedChanges = (s: WorkspaceState) => s.versions.at(-1)?.schema !== s.schema;
export const selectCanUndo = (s: WorkspaceState) => s.past.length > 0;
export const selectCanRedo = (s: WorkspaceState) => s.future.length > 0;
