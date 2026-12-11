import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Project } from "@/mcp/project";
import { legacyKey, readStored, STORAGE_KEYS } from "@/lib/storage-keys";
import type { KeyValueStore } from "@/lib/storage-keys";
import { emptySchema } from "@/core/schema/types";

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe("browser storage after the DraftDB → Archly rename", () => {
  it("maps every new key to its old draftdb key", () => {
    expect(legacyKey(STORAGE_KEYS.tryWorkspace)).toBe("draftdb:try");
    expect(legacyKey(STORAGE_KEYS.tryChat)).toBe("draftdb:try:chat");
    expect(legacyKey(STORAGE_KEYS.theme)).toBe("draftdb:theme");
    expect(legacyKey("other")).toBeNull();
  });

  it("moves a value stored under the old key to the new key on first read", () => {
    const store = memoryStore({ "draftdb:try": '{"state":{"projectName":"Shop"},"version":1}' });
    expect(readStored(STORAGE_KEYS.tryWorkspace, store)).toContain("Shop");
    expect(store.data.get("archly:try")).toContain("Shop");
    expect(store.data.has("draftdb:try")).toBe(false);
  });

  it("prefers the new key when both exist", () => {
    const store = memoryStore({ "archly:theme": "dark", "draftdb:theme": "light" });
    expect(readStored(STORAGE_KEYS.theme, store)).toBe("dark");
  });

  it("returns null when nothing is stored", () => {
    expect(readStored(STORAGE_KEYS.guestName, memoryStore())).toBeNull();
  });
});

describe("MCP project files after the rename", () => {
  let root: string;
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("uses archly.schema.json in a new project", () => {
    root = mkdtempSync(join(tmpdir(), "archly-new-"));
    const p = new Project(root);
    p.save(emptySchema("postgres"), "Empty", null);
    expect(existsSync(join(root, "archly.schema.json"))).toBe(true);
    expect(existsSync(join(root, ".archly", "versions", "0001.json"))).toBe(true);
  });

  it("keeps reading and writing draftdb.schema.json in an existing project", () => {
    root = mkdtempSync(join(tmpdir(), "archly-legacy-"));
    writeFileSync(join(root, "draftdb.schema.json"), JSON.stringify(emptySchema("mysql")));
    const p = new Project(root);
    expect(p.schemaFile).toBe("draftdb.schema.json");
    expect(p.readSchema().dialect).toBe("mysql");
    p.save(emptySchema("mysql"), "Again", null);
    expect(existsSync(join(root, ".draftdb", "versions", "0001.json"))).toBe(true);
    expect(existsSync(join(root, "archly.schema.json"))).toBe(false);
    expect(JSON.parse(readFileSync(join(root, "draftdb.schema.json"), "utf8")).dialect).toBe("mysql");
  });
});
