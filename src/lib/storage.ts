import { createJSONStorage } from "zustand/middleware";
import { readStored } from "./storage-keys";

/**
 * localStorage for zustand `persist` that refuses to write until the store has
 * hydrated. Stores use `skipHydration` (to avoid SSR mismatches), and persist
 * writes on every `set`: without this guard, any update that happens before
 * rehydration (or a store re-created by hot reload) would overwrite the user's
 * saved work with defaults.
 */
let paused = false;

/** Suspends all guarded writes (while switching between a server project and the local workspace). */
export function pausePersistence(value: boolean) {
  paused = value;
}

export function guardedLocalStorage<S>(hasHydrated: () => boolean) {
  return createJSONStorage<S>(() => ({
    getItem: (key) => readStored(key),
    setItem: (key, value) => {
      if (!paused && hasHydrated()) localStorage.setItem(key, value);
    },
    removeItem: (key) => localStorage.removeItem(key),
  }));
}
