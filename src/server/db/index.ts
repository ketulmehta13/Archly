import "server-only";
import { join } from "node:path";
import { createMemoryDb } from "./memory";
import { describeMongo } from "./mongo-target";
import { DbConfigError } from "./types";
import type { Db } from "./types";

export * from "./types";

const cache = globalThis as unknown as { __archlyDb?: Promise<Db>; __archlyDbKey?: string };

/**
 * The configured database, created once per process:
 * - MONGODB_URI set → MongoDB
 * - ARCHLY_STORE=memory (or the older DRAFTDB_STORE) → in-memory (tests)
 * - otherwise, outside production → JSON file in ./.data
 * Production without MONGODB_URI is a configuration error (serverless file
 * systems are read-only and per-instance).
 */
export function getDb(env: Record<string, string | undefined> = process.env): Promise<Db> {
  // `next dev` reloads .env.local without restarting: if the database settings
  // changed since the store was opened (e.g. MONGODB_URI was added), open the new one
  // instead of silently reading accounts from the old store.
  const key = [env.ARCHLY_STORE ?? env.DRAFTDB_STORE ?? "", env.MONGODB_URI ?? "", env.MONGODB_DB ?? ""].join("\n");
  if (cache.__archlyDb && cache.__archlyDbKey !== undefined && cache.__archlyDbKey !== key) cache.__archlyDb = undefined;
  if (!cache.__archlyDb) cache.__archlyDbKey = key;
  cache.__archlyDb ??= open(env).catch((e: unknown) => {
    cache.__archlyDb = undefined;
    throw e;
  });
  return cache.__archlyDb;
}

/** One line, once per process, saying where accounts and projects are read from (never the password). */
export function describeStore(env: Record<string, string | undefined> = process.env): string {
  if ((env.ARCHLY_STORE ?? env.DRAFTDB_STORE) === "memory") return "in-memory store (ARCHLY_STORE=memory)";
  if (env.MONGODB_URI) return describeMongo(env.MONGODB_URI, env);
  return `JSON file ${join(".data", "draftdb.json")} (MONGODB_URI is not set)`;
}

async function open(env: Record<string, string | undefined>): Promise<Db> {
  if (env.NODE_ENV !== "test") console.info(`[archly] Database: ${describeStore(env)}`);
  if ((env.ARCHLY_STORE ?? env.DRAFTDB_STORE) === "memory") return createMemoryDb();
  if (env.MONGODB_URI) {
    const { createMongoDb } = await import("./mongo");
    return createMongoDb(env.MONGODB_URI, env);
  }
  if (env.NODE_ENV === "production")
    throw new DbConfigError("No database configured: set MONGODB_URI.");
  return createMemoryDb(join(process.cwd(), ".data", "draftdb.json"));
}

/** Test helper: swap in a fresh database. */
export function setDbForTests(db: Db | null) {
  cache.__archlyDb = db ? Promise.resolve(db) : undefined;
  cache.__archlyDbKey = undefined;
}
