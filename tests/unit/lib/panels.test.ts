import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { useUi } from "@/stores/ui";

/** The editor's chat and side panel remember the user's own open / close choice. */

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.panels) ?? "{}") as Record<string, boolean>;

describe("editor panel state", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("window", { innerWidth: 1440, requestAnimationFrame: () => 0 });
    useUi.setState({ chatOpen: false, inspectorOpen: true, chatFocus: 0 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("starts with the chat and the inspector collapsed", () => {
    useUi.getState().loadPanels();
    expect(useUi.getState().chatOpen).toBe(false);
    expect(useUi.getState().inspectorOpen).toBe(false);
  });

  it("remembers the user opening and closing the chat, and asks for focus on open", () => {
    useUi.getState().openChat();
    expect(useUi.getState().chatOpen).toBe(true);
    expect(useUi.getState().chatFocus).toBe(1);
    expect(saved().chat).toBe(true);

    useUi.setState({ chatOpen: false });
    useUi.getState().loadPanels();
    expect(useUi.getState().chatOpen).toBe(true);

    useUi.getState().closeChat();
    expect(saved().chat).toBe(false);
  });

  it("does not remember the chat opening by itself to show a reply", () => {
    useUi.getState().revealChat();
    expect(useUi.getState().chatOpen).toBe(true);
    expect(saved().chat).toBeUndefined();
    useUi.getState().loadPanels();
    expect(useUi.getState().chatOpen).toBe(false);
  });

  it("remembers the side panel, which starts closed on narrow screens", () => {
    vi.stubGlobal("window", { innerWidth: 900, requestAnimationFrame: () => 0 });
    useUi.getState().loadPanels();
    expect(useUi.getState().inspectorOpen).toBe(false);

    useUi.getState().setInspectorOpen(true);
    useUi.getState().loadPanels();
    expect(useUi.getState().inspectorOpen).toBe(true);
  });

  it("toggles with Ctrl/⌘ K semantics", () => {
    useUi.getState().toggleChat();
    expect(useUi.getState().chatOpen).toBe(true);
    useUi.getState().toggleChat();
    expect(useUi.getState().chatOpen).toBe(false);
  });
});
