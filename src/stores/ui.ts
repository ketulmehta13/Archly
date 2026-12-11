import { create } from "zustand";
import type { ModuleId } from "@/core/modules/common";
import type { Selection } from "./workspace";

export type RightTab = "inspect" | "code" | "lint" | "issues" | "comments" | "history";

/** Ephemeral UI state that is not part of the schema or history. */
interface UiState {
  /** The module shown in the editor (module bar). */
  module: ModuleId;
  setModule: (module: ModuleId) => void;
  /** Entity awaiting delete confirmation. */
  pendingDelete: Selection;
  requestDelete: (target: Selection) => void;
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean) => void;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  /** Left panel mode: draft schema changes, or ask for SQL. */
  chatMode: "draft" | "ask";
  setChatMode: (mode: "draft" | "ask") => void;
  rightTab: RightTab;
  setRightTab: (tab: RightTab) => void;
  /** Version number the Code tab's migration view diffs against the current schema. */
  migrationFrom: number | null;
  showMigration: (from: number) => void;
  /**
   * Estimated rows per table for the migration safety check: filled by a live
   * PostgreSQL import (planner estimates) or typed in by the user.
   */
  rowEstimates: Record<string, number>;
  setRowEstimates: (estimates: Record<string, number>) => void;
  setRowEstimate: (table: string, rows: number | null) => void;
  importOpen: boolean;
  setImportOpen: (open: boolean) => void;
  seedOpen: boolean;
  setSeedOpen: (open: boolean) => void;
  githubOpen: boolean;
  setGithubOpen: (open: boolean) => void;
  /** Template gallery: open state and the template shown first. */
  templatesOpen: boolean;
  templatePick: string | null;
  openTemplates: (pick?: string | null) => void;
  closeTemplates: () => void;
}

export const useUi = create<UiState>()((set) => ({
  module: "database",
  setModule: (module) => set({ module }),
  pendingDelete: null,
  requestDelete: (pendingDelete) => set({ pendingDelete }),
  inspectorOpen: true,
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  chatOpen: true,
  setChatOpen: (chatOpen) => set({ chatOpen }),
  chatMode: "draft",
  setChatMode: (chatMode) => set({ chatMode, chatOpen: true }),
  rightTab: "inspect",
  setRightTab: (rightTab) => set({ rightTab, inspectorOpen: true }),
  migrationFrom: null,
  showMigration: (migrationFrom) => set({ migrationFrom, rightTab: "code", inspectorOpen: true }),
  rowEstimates: {},
  setRowEstimates: (rowEstimates) => set({ rowEstimates }),
  setRowEstimate: (table, rows) =>
    set((s) => {
      const next = { ...s.rowEstimates };
      if (rows === null || !Number.isFinite(rows) || rows < 0) delete next[table];
      else next[table] = Math.round(rows);
      return { rowEstimates: next };
    }),
  importOpen: false,
  setImportOpen: (importOpen) => set({ importOpen }),
  seedOpen: false,
  setSeedOpen: (seedOpen) => set({ seedOpen }),
  githubOpen: false,
  setGithubOpen: (githubOpen) => set({ githubOpen }),
  templatesOpen: false,
  templatePick: null,
  openTemplates: (pick = null) => set({ templatesOpen: true, templatePick: pick }),
  closeTemplates: () => set({ templatesOpen: false }),
}));
