import "server-only";
import { join } from "node:path";
import { createMemoryDb } from "./memory";
import { DbConfigError } from "./types";
import type { Db } from "./types";

export * from "./types";

const cache = globalThis as unknown as { __archlyDb?: Promise<Db> };

/**
 * The configured database, created once per process:
 * - MONGODB_URI set → MongoDB
 * - ARCHLY_STORE=memory (or the older DRAFTDB_STORE) → in-memory (tests)
 * - otherwise, outside production → JSON file in ./.data
 * Production without MONGODB_URI is a configuration error (serverless file
 * systems are read-only and per-instance).
 */
export function getDb(env: Record<string, string | undefined> = process.env): Promise<Db> {
  cache.__archlyDb ??= open(env).catch((e: unknown) => {
    cache.__archlyDb = undefined;
    throw e;
  });
  return cache.__archlyDb;
}

async function open(env: Record<string, string | undefined>): Promise<Db> {
  if ((env.ARCHLY_STORE ?? env.DRAFTDB_STORE) === "memory") return createMemoryDb();
  if (env.MONGODB_URI) {
    const { createMongoDb } = await import("./mongo");
    return createMongoDb(env.MONGODB_URI);
  }
  if (env.NODE_ENV === "production")
    throw new DbConfigError("No database configured: set MONGODB_URI.");
  return createMemoryDb(join(process.cwd(), ".data", "draftdb.json"));
}

/** Test helper: swap in a fresh database. */
export function setDbForTests(db: Db | null) {
  cache.__archlyDb = db ? Promise.resolve(db) : undefined;
}
