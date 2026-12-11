/**
 * Browser storage keys. The project was called DraftDB before it became
 * Archly, and keys used to start with "draftdb:". Reads go through
 * `readStored`, which copies an old value to its new key the first time it is
 * read, so nobody loses their /try work, chat, theme or saved settings.
 */

export const STORAGE_KEYS = {
  theme: "archly:theme",
  tryWorkspace: "archly:try",
  tryChat: "archly:try:chat",
  githubRepo: "archly:github-repo",
  guestName: "archly:guest-name",
  /** Open / closed state of the editor's AI chat and side panel. */
  panels: "archly:panels",
} as const;

/** The key a value was stored under before the rename, if there was one. */
export function legacyKey(key: string): string | null {
  return key.startsWith("archly:") ? `draftdb:${key.slice("archly:".length)}` : null;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Reads `key`, falling back to its pre-rename key. A value found only under the
 * old key is copied to the new one, then the old one is removed.
 */
export function readStored(key: string, store: KeyValueStore | undefined = safeLocalStorage()): string | null {
  if (!store) return null;
  try {
    const current = store.getItem(key);
    if (current !== null) return current;
    const old = legacyKey(key);
    if (!old) return null;
    const value = store.getItem(old);
    if (value === null) return null;
    try {
      store.setItem(key, value);
      store.removeItem(old);
    } catch {
      // quota or private mode: still return the old value for this session
    }
    return value;
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string, store: KeyValueStore | undefined = safeLocalStorage()) {
  try {
    store?.setItem(key, value);
  } catch {
    // storage unavailable (private mode)
  }
}

function safeLocalStorage(): KeyValueStore | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
