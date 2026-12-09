import { create } from "zustand";
import type { Selection } from "./workspace";

/** Ephemeral UI state that is not part of the schema or history. */
interface UiState {
  /** Entity awaiting delete confirmation. */
  pendingDelete: Selection;
  requestDelete: (target: Selection) => void;
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean) => void;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
}

export const useUi = create<UiState>()((set) => ({
  pendingDelete: null,
  requestDelete: (pendingDelete) => set({ pendingDelete }),
  inspectorOpen: true,
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  chatOpen: true,
  setChatOpen: (chatOpen) => set({ chatOpen }),
}));
