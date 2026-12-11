import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { validateSchema } from "@/core/schema/validate";
import type { Schema } from "@/core/schema/types";
import { schemaSchema } from "@/core/schema/zod";
import { deepEqual } from "@/core/util";

/**
 * File-mode project for the MCP server: the schema lives in
 * `archly.schema.json` (the same JSON as the app's "Archly JSON" export) and
 * every saved change is a snapshot in `.archly/versions/`. Projects started
 * before the rename keep their `draftdb.schema.json` and `.draftdb/` folder,
 * which are still read and written. Every path is resolved inside the project
 * root; nothing outside it is read or written.
 */

export const SCHEMA_FILE = "archly.schema.json";
export const STATE_DIR = ".archly";
/** File names used before Archly was renamed Archly. */
export const LEGACY_SCHEMA_FILE = "draftdb.schema.json";
export const LEGACY_STATE_DIR = ".draftdb";
/** Largest file the server will read (schema, version or import source). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** An expected failure, reported to the client as a tool error rather than thrown as a protocol error. */
export class ToolError extends Error {}

export interface VersionMeta {
  n: number;
  label: string;
  createdAt: string;
  /** The version this one was made from; undo returns to it. */
  parent: number | null;
}

export interface Version extends VersionMeta {
  schema: Schema;
}

export class Project {
  readonly root: string;
  /** `archly.schema.json`, or `draftdb.schema.json` in a project made before the rename. */
  readonly schemaFile: string;
  readonly stateDir: string;

  private get versionsDir() {
    return `${this.stateDir}/versions`;
  }

  private get headFile() {
    return `${this.stateDir}/head.json`;
  }

  constructor(root: string) {
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`Project root is not a directory: ${root}`);
    this.root = realpathSync(resolve(root));
    const legacy =
      !existsSync(join(this.root, SCHEMA_FILE)) &&
      (existsSync(join(this.root, LEGACY_SCHEMA_FILE)) || existsSync(join(this.root, LEGACY_STATE_DIR)));
    this.schemaFile = legacy ? LEGACY_SCHEMA_FILE : SCHEMA_FILE;
    this.stateDir = legacy ? LEGACY_STATE_DIR : STATE_DIR;
  }

  /**
   * Resolves a client-supplied path inside the root. Rejects `..` escapes and
   * symlinks that lead outside, for files that exist and for new files alike
   * (by checking the nearest existing parent).
   */
  resolvePath(p: string): string {
    if (typeof p !== "string" || !p.trim()) throw new ToolError("A path is required.");
    if (p.includes("\0")) throw new ToolError("Invalid path.");
    const full = resolve(this.root, p);
    if (!this.isInside(full)) throw new ToolError(`"${p}" is outside the project folder.`);
    let existing = full;
    while (!existsSync(existing)) {
      const up = dirname(existing);
      if (up === existing) break;
      existing = up;
    }
    if (!this.isInside(realpathSync(existing))) throw new ToolError(`"${p}" is outside the project folder.`);
    return full;
  }

  private isInside(full: string): boolean {
    const rel = relative(this.root, full);
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  }

  /** Project-relative path with forward slashes, for messages. */
  display(full: string): string {
    return relative(this.root, full).split(sep).join("/") || ".";
  }

  readText(p: string): string {
    const full = this.resolvePath(p);
    if (!existsSync(full) || !statSync(full).isFile()) throw new ToolError(`File not found: ${this.display(full)}`);
    if (statSync(full).size > MAX_FILE_BYTES) throw new ToolError(`${this.display(full)} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
    return readFileSync(full, "utf8");
  }

  /** Writes atomically (temp file + rename) so a crash never leaves half a file. */
  writeText(p: string, text: string): string {
    const full = this.resolvePath(p);
    mkdirSync(dirname(full), { recursive: true });
    const tmp = `${full}.${process.pid}.tmp`;
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, full);
    return full;
  }

  hasSchema(): boolean {
    return existsSync(join(this.root, this.schemaFile));
  }

  /** The working schema, validated the same way as a JSON import in the app. */
  readSchema(): Schema {
    if (!this.hasSchema())
      throw new ToolError(`No ${this.schemaFile} in ${this.root}. Call init_schema or import_schema first.`);
    return parseSchemaJson(this.readText(this.schemaFile), this.schemaFile);
  }

  versions(): VersionMeta[] {
    const dir = join(this.root, this.versionsDir);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => /^\d{4,}\.json$/.test(f))
      .map((f) => {
        const { schema: _schema, ...meta } = this.version(Number(f.slice(0, -5)));
        return meta;
      })
      .sort((a, b) => a.n - b.n);
  }

  version(n: number): Version {
    const file = `${this.versionsDir}/${String(n).padStart(4, "0")}.json`;
    if (!existsSync(join(this.root, file))) throw new ToolError(`Version ${n} does not exist.`);
    let raw: unknown;
    try {
      raw = JSON.parse(this.readText(file));
    } catch {
      throw new ToolError(`Version ${n} is not valid JSON.`);
    }
    const v = raw as Partial<Version>;
    if (typeof v.label !== "string" || typeof v.createdAt !== "string")
      throw new ToolError(`Version ${n} is not an Archly version file.`);
    return {
      n,
      label: v.label,
      createdAt: v.createdAt,
      parent: typeof v.parent === "number" ? v.parent : null,
      schema: parseSchemaJson(JSON.stringify(v.schema), `version ${n}`),
    };
  }

  head(): number | null {
    if (!existsSync(join(this.root, this.headFile))) return this.versions().at(-1)?.n ?? null;
    try {
      const h = (JSON.parse(this.readText(this.headFile)) as { head?: unknown }).head;
      return typeof h === "number" ? h : null;
    } catch {
      return null;
    }
  }

  /** Saves `schema` as the working copy and records it as a new version. */
  save(schema: Schema, label: string, parent: number | null = this.head()): VersionMeta {
    const n = (this.versions().at(-1)?.n ?? 0) + 1;
    const meta: VersionMeta = { n, label: label.slice(0, 200), createdAt: new Date().toISOString(), parent };
    this.writeText(`${this.versionsDir}/${String(n).padStart(4, "0")}.json`, `${JSON.stringify({ ...meta, schema }, null, 2)}\n`);
    this.writeSchemaFile(schema);
    this.writeText(this.headFile, `${JSON.stringify({ head: n })}\n`);
    return meta;
  }

  /**
   * Returns the working copy to the version before the current one. If the
   * file was edited by hand since the last version, those edits are saved as
   * a version first and undo returns to the last version, so nothing is lost.
   */
  undo(): { restored: VersionMeta; undone: VersionMeta } {
    const current = this.readSchema();
    let head = this.head();
    if (head !== null && !deepEqual(this.version(head).schema, current)) {
      head = this.save(current, "Edits made outside Archly", head).n;
    }
    if (head === null) throw new ToolError("Nothing to undo: there is no saved version yet.");
    const undone = this.version(head);
    if (undone.parent === null) throw new ToolError(`Nothing to undo: version ${head} is the first version.`);
    const restored = this.version(undone.parent);
    this.writeSchemaFile(restored.schema);
    this.writeText(this.headFile, `${JSON.stringify({ head: restored.n })}\n`);
    const { schema: _a, ...undoneMeta } = undone;
    const { schema: _b, ...restoredMeta } = restored;
    return { restored: restoredMeta, undone: undoneMeta };
  }

  private writeSchemaFile(schema: Schema) {
    this.writeText(this.schemaFile, `${JSON.stringify(schema, null, 2)}\n`);
  }
}

export function parseSchemaJson(text: string, what: string): Schema {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ToolError(`${what} is not valid JSON.`);
  }
  const parsed = schemaSchema.safeParse(raw);
  if (!parsed.success) throw new ToolError(`${what} is not an Archly schema: ${parsed.error.issues[0]?.message ?? "invalid"}.`);
  const issues = validateSchema(parsed.data);
  if (issues.length) throw new ToolError(`${what} is inconsistent: ${issues[0]!.message}`);
  return parsed.data;
}
