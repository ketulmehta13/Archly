import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { DuplicateKeyError } from "./types";
import type { Collection, Db, FindOptions } from "./types";

/**
 * In-process store: plain maps, optionally persisted to one JSON file (the
 * zero-setup development database). Writes are serialised and atomic
 * (write to a temp file, then rename). Not for production or multiple
 * processes: use MongoDB there.
 */

type Row = { id: string };

const matches = <T extends Row>(row: T, filter: Partial<T>) =>
  Object.entries(filter).every(([k, v]) => v === undefined || (row as Record<string, unknown>)[k] === v);

class MemoryCollection<T extends Row> implements Collection<T> {
  constructor(
    readonly rows: Map<string, T>,
    private readonly unique: (keyof T)[],
    private readonly persist: () => Promise<void>,
  ) {}

  async findOne(filter: Partial<T>) {
    for (const r of this.rows.values()) if (matches(r, filter)) return structuredClone(r);
    return null;
  }

  async find(filter: Partial<T>, options: FindOptions<T> = {}) {
    let out = [...this.rows.values()].filter((r) => matches(r, filter));
    const { sort, limit } = options;
    if (sort)
      out.sort((a, b) => {
        const x = a[sort.field] as unknown as number | string;
        const y = b[sort.field] as unknown as number | string;
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
    if (limit !== undefined) out = out.slice(0, limit);
    return out.map((r) => structuredClone(r));
  }

  async count(filter: Partial<T>) {
    return [...this.rows.values()].filter((r) => matches(r, filter)).length;
  }

  private checkUnique(doc: T, ignoreId?: string) {
    for (const key of this.unique)
      for (const r of this.rows.values())
        if (r.id !== ignoreId && r[key] === doc[key]) throw new DuplicateKeyError(String(key));
  }

  async insert(doc: T) {
    if (this.rows.has(doc.id)) throw new DuplicateKeyError("id");
    this.checkUnique(doc);
    this.rows.set(doc.id, structuredClone(doc));
    await this.persist();
    return structuredClone(doc);
  }

  async update(filter: Partial<T>, patch: Partial<T>) {
    for (const r of this.rows.values()) {
      if (!matches(r, filter)) continue;
      const next = { ...r, ...structuredClone(patch), id: r.id };
      this.checkUnique(next, r.id);
      this.rows.set(r.id, next);
      await this.persist();
      return structuredClone(next);
    }
    return null;
  }

  async deleteMany(filter: Partial<T>) {
    let n = 0;
    for (const [id, r] of this.rows) if (matches(r, filter)) n += this.rows.delete(id) ? 1 : 0;
    if (n) await this.persist();
    return n;
  }
}

const COLLECTIONS = [
  "users",
  "projects",
  "versions",
  "messages",
  "shares",
  "comments",
  "counters",
  "workspaces",
  "members",
  "tokens",
  "plans",
  "usage",
  "upgrades",
  "invites",
  "audit",
  "settings",
  "ailogs",
  "tickets",
  "sessions",
  "feedback",
  "submissions",
  "promptVersions",
] as const;

/** Creates an in-memory Db; with `file`, loads from and saves to that JSON file. */
export async function createMemoryDb(file?: string): Promise<Db> {
  let data: Record<string, Row[]> = {};
  if (file) {
    try {
      data = JSON.parse(await readFile(file, "utf8")) as Record<string, Row[]>;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }

  const maps = Object.fromEntries(
    COLLECTIONS.map((c) => [c, new Map((data[c] ?? []).map((r) => [r.id, r]))]),
  ) as Record<(typeof COLLECTIONS)[number], Map<string, Row>>;

  let queue = Promise.resolve();
  const persist = file
    ? () => {
        const snapshot = JSON.stringify(Object.fromEntries(COLLECTIONS.map((c) => [c, [...maps[c].values()]])));
        queue = queue.then(async () => {
          await mkdir(dirname(file), { recursive: true });
          const tmp = `${file}.${process.pid}.tmp`;
          await writeFile(tmp, snapshot, "utf8");
          await rename(tmp, file);
        });
        return queue;
      }
    : async () => {};

  const col = <T extends Row>(name: (typeof COLLECTIONS)[number], unique: (keyof T)[] = []) =>
    new MemoryCollection<T>(maps[name] as unknown as Map<string, T>, unique, persist);

  return {
    kind: file ? "file" : "memory",
    users: col("users", ["email"]),
    projects: col("projects"),
    versions: col("versions"),
    messages: col("messages"),
    shares: col("shares", ["token"]),
    comments: col("comments"),
    counters: col("counters"),
    workspaces: col("workspaces"),
    tokens: col("tokens"),
    members: col("members"),
    plans: col("plans"),
    usage: col("usage"),
    upgrades: col("upgrades"),
    invites: col("invites", ["tokenHash"]),
    audit: col("audit"),
    settings: col("settings"),
    ailogs: col("ailogs"),
    tickets: col("tickets"),
    sessions: col("sessions"),
    feedback: col("feedback"),
    submissions: col("submissions"),
    promptVersions: col("promptVersions"),
  };
}
