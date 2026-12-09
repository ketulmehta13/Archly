import { createJSONStorage } from "zustand/middleware";

/**
 * localStorage for zustand `persist` that refuses to write until the store has
 * hydrated. Stores use `skipHydration` (to avoid SSR mismatches), and persist
 * writes on every `set`: without this guard, any update that happens before
 * rehydration (or a store re-created by hot reload) would overwrite the user's
 * saved work with defaults.
 */
export function guardedLocalStorage<S>(hasHydrated: () => boolean) {
  return createJSONStorage<S>(() => ({
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => {
      if (hasHydrated()) localStorage.setItem(key, value);
    },
    removeItem: (key) => localStorage.removeItem(key),
  }));
}
