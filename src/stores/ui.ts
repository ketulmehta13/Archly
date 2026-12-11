import { create } from "zustand";
import type { ModuleId } from "@/core/modules/common";
import { readStored, STORAGE_KEYS, writeStored } from "@/lib/storage-keys";
import type { Selection } from "./workspace";

export type RightTab = "inspect" | "health" | "code" | "lint" | "comments" | "history";

/** The AI command bar; focus returns to it when the AI panel closes. */
export const CHAT_TOGGLE_ID = "ai-command-bar";

/** What the AI will change, shown as a chip in its input (e.g. "Page: /checkout"). */
export interface AiContext {
  kind: string;
  label: string;
}

interface PanelPrefs {
  chat?: boolean;
  inspector?: boolean;
}

function readPanels(): PanelPrefs {
  try {
    const raw = readStored(STORAGE_KEYS.panels);
    const value: unknown = raw ? JSON.parse(raw) : null;
    return value && typeof value === "object" ? (value as PanelPrefs) : {};
  } catch {
    return {};
  }
}

/** Remembers a panel the user opened or closed themselves (automatic opens are not saved). */
function savePanel(patch: PanelPrefs) {
  writeStored(STORAGE_KEYS.panels, JSON.stringify({ ...readPanels(), ...patch }));
}

/** Ephemeral UI state that is not part of the schema or history. */
interface UiState {
  /** The module shown in the editor (module bar). */
  module: ModuleId;
  setModule: (module: ModuleId) => void;
  /** The Export step (health check and downloads) is open instead of a module. */
  exportOpen: boolean;
  openExport: () => void;
  /** The item open in a detail drawer, for the AI context chip. */
  aiContext: AiContext | null;
  setAiContext: (context: AiContext | null) => void;
  /** Entity awaiting delete confirmation. */
  pendingDelete: Selection;
  requestDelete: (target: Selection) => void;
  inspectorOpen: boolean;
  /** Opens or closes the side panel at the user's request (remembered). */
  setInspectorOpen: (open: boolean) => void;
  /** The AI chat: collapsed to the ✨ button by default. */
  chatOpen: boolean;
  /** Bumped when the chat should take keyboard focus. */
  chatFocus: number;
  /** The user opened the chat (✨ or Ctrl/⌘ K): remembered, and focus moves into it. */
  openChat: () => void;
  /** The user closed the chat: remembered, and focus returns to the ✨ button. */
  closeChat: () => void;
  toggleChat: () => void;
  /** Opens the chat to show an AI reply without changing the remembered state. */
  revealChat: () => void;
  /** Applies the remembered panel state (after hydration, in the browser). */
  loadPanels: () => void;
  /** Bumped to run the open module's primary action (e.g. from the Issues panel). */
  primaryTick: number;
  requestPrimary: () => void;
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

export const useUi = create<UiState>()((set, get) => ({
  module: "database",
  setModule: (module) => set({ module, exportOpen: false, aiContext: null }),
  exportOpen: false,
  openExport: () => set({ exportOpen: true, chatOpen: false, aiContext: null }),
  aiContext: null,
  setAiContext: (aiContext) => set({ aiContext }),
  pendingDelete: null,
  requestDelete: (pendingDelete) => set({ pendingDelete }),
  inspectorOpen: false,
  setInspectorOpen: (inspectorOpen) => {
    set({ inspectorOpen });
    savePanel({ inspector: inspectorOpen });
  },
  chatOpen: false,
  chatFocus: 0,
  openChat: () => {
    set((s) => ({ chatOpen: true, chatFocus: s.chatFocus + 1 }));
    savePanel({ chat: true });
  },
  closeChat: () => {
    set({ chatOpen: false });
    savePanel({ chat: false });
    if (typeof window !== "undefined")
      window.requestAnimationFrame(() => document.getElementById(CHAT_TOGGLE_ID)?.focus());
  },
  toggleChat: () => (get().chatOpen ? get().closeChat() : get().openChat()),
  revealChat: () => set({ chatOpen: true }),
  primaryTick: 0,
  requestPrimary: () => set((s) => ({ primaryTick: s.primaryTick + 1 })),
  loadPanels: () => {
    const prefs = readPanels();
    set({
      chatOpen: prefs.chat ?? false,
      // The side panel starts collapsed; it opens from the top bar (or when an item is selected).
      inspectorOpen: prefs.inspector ?? false,
    });
  },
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
