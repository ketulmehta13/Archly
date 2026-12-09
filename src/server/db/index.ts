import "server-only";
import { join } from "node:path";
import { createMemoryDb } from "./memory";
import { DbConfigError } from "./types";
import type { Db } from "./types";

export * from "./types";

const cache = globalThis as unknown as { __draftdbDb?: Promise<Db> };

/**
 * The configured database, created once per process:
 * - MONGODB_URI set → MongoDB
 * - DRAFTDB_STORE=memory → in-memory (tests)
 * - otherwise, outside production → JSON file in ./.data
 * Production without MONGODB_URI is a configuration error (serverless file
 * systems are read-only and per-instance).
 */
export function getDb(env: Record<string, string | undefined> = process.env): Promise<Db> {
  cache.__draftdbDb ??= open(env).catch((e: unknown) => {
    cache.__draftdbDb = undefined;
    throw e;
  });
  return cache.__draftdbDb;
}

async function open(env: Record<string, string | undefined>): Promise<Db> {
  if (env.DRAFTDB_STORE === "memory") return createMemoryDb();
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
  cache.__draftdbDb = db ? Promise.resolve(db) : undefined;
}
