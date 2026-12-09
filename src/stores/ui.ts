import { create } from "zustand";
import type { Selection } from "./workspace";

export type RightTab = "inspect" | "code" | "history";

/** Ephemeral UI state that is not part of the schema or history. */
interface UiState {
  /** Entity awaiting delete confirmation. */
  pendingDelete: Selection;
  requestDelete: (target: Selection) => void;
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean) => void;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  rightTab: RightTab;
  setRightTab: (tab: RightTab) => void;
}

export const useUi = create<UiState>()((set) => ({
  pendingDelete: null,
  requestDelete: (pendingDelete) => set({ pendingDelete }),
  inspectorOpen: true,
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  chatOpen: true,
  setChatOpen: (chatOpen) => set({ chatOpen }),
  rightTab: "inspect",
  setRightTab: (rightTab) => set({ rightTab, inspectorOpen: true }),
}));
