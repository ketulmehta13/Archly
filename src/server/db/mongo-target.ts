/**
 * Which MongoDB database Archly uses. Shared by the app and the account
 * scripts (no imports, so `node scripts/*.ts` can load it), so they always
 * read and write the same place.
 *
 * Order: MONGODB_DB, then the database in the URI path, then "draftdb", the
 * database every account has lived in since before the rename. Without this
 * fallback a URI with no path would make mongoose use a database named "test".
 */

export const DEFAULT_MONGO_DB = "draftdb";

/** The database named in the URI path ("mongodb+srv://u:p@host/draftdb?x=1" → "draftdb"), or null. */
export function uriDbName(uri: string): string | null {
  const m = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?#]*)/i.exec(uri.trim());
  const name = m?.[1] ? decodeURIComponent(m[1]).trim() : "";
  return name || null;
}

export function mongoDbName(uri: string, env: Record<string, string | undefined> = {}): string {
  return env.MONGODB_DB?.trim() || uriDbName(uri) || DEFAULT_MONGO_DB;
}

/** The host part without credentials, for logs ("cluster0.abcd.mongodb.net"). */
export function mongoHost(uri: string): string {
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?#]+)/i.exec(uri.trim());
  return m?.[1] ?? "unknown host";
}

/** One line for logs and scripts, never including the password. */
export function describeMongo(uri: string, env: Record<string, string | undefined> = {}): string {
  const name = mongoDbName(uri, env);
  const source = env.MONGODB_DB?.trim() ? "MONGODB_DB" : uriDbName(uri) ? "MONGODB_URI path" : "default";
  return `MongoDB database "${name}" on ${mongoHost(uri)} (from ${source})`;
}
