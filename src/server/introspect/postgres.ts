import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { HttpError } from "@/server/http";

/**
 * Read-only introspection of a live PostgreSQL database.
 *
 * Safety model:
 *  - The connection string is parsed here; only host, port, user, password,
 *    database and sslmode are used (`options`, `host=` sockets etc. are ignored).
 *  - The host is resolved once and every address is checked: private,
 *    loopback, link-local, CGNAT, metadata and multicast ranges are refused
 *    unless explicitly allowed (local development). We then connect to the
 *    checked IP, so DNS cannot rebind between the check and the connection.
 *  - Everything runs inside `BEGIN READ ONLY` with short connect / statement
 *    timeouts, and only catalog tables are queried (bound parameters).
 *  - The connection string is never logged, stored or echoed in errors.
 *
 * The catalog is rendered as DDL and fed through the regular SQL importer, so
 * live imports get the same sanitising and validation as pasted SQL.
 */

export interface PgClientLike {
  connect(): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

export interface PgConnectConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl: false | { rejectUnauthorized: boolean; servername?: string };
  connectionTimeoutMillis: number;
  statement_timeout: number;
  query_timeout: number;
  application_name: string;
}

export interface IntrospectOptions {
  connectionString: string;
  /** Postgres schema (namespace) to read; `public` by default. */
  schema?: string;
  /** Allow private / loopback hosts (local development only). */
  allowPrivate?: boolean;
  /** Test seams. */
  createClient?: (config: PgConnectConfig) => PgClientLike | Promise<PgClientLike>;
  resolve?: (host: string) => Promise<string[]>;
}

export interface IntrospectResult {
  ddl: string;
  tables: number;
  schema: string;
  /** Planner row estimates (pg_class.reltuples) per table; tables never analyzed are left out. */
  rowEstimates: Record<string, number>;
}

/** pg_class.reltuples is -1 (PostgreSQL 14+) or 0 for tables that were never vacuumed or analyzed. */
export function rowEstimates(tables: Record<string, unknown>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of tables) {
    const n = Number(t.row_estimate);
    if (typeof t.name === "string" && Number.isFinite(n) && n >= 0) out[t.name] = Math.round(n);
  }
  return out;
}

export const MAX_TABLES = 300;
export const SCHEMA_NAME_RE = /^[A-Za-z_][A-Za-z0-9_$]{0,62}$/;

const CONNECT_TIMEOUT_MS = 8_000;
const STATEMENT_TIMEOUT_MS = 10_000;

/** Parses a postgres:// URL into connection parts, refusing anything unusual. */
export function parseConnectionString(raw: string) {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new HttpError(400, "That doesn't look like a postgres:// connection string.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
    throw new HttpError(400, "Only postgres:// or postgresql:// connection strings are supported.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host) throw new HttpError(400, "The connection string has no host.");
  const port = url.port ? Number(url.port) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new HttpError(400, "Invalid port.");
  const database = decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres";
  if (database.includes("/")) throw new HttpError(400, "Invalid database name.");
  const user = decodeURIComponent(url.username);
  if (!user) throw new HttpError(400, "The connection string needs a user name.");
  // Other parameters (options, host=, pgbouncer, …) are ignored: the client
  // config is built field by field below and never sees the raw string.
  const sslmode = url.searchParams.get("sslmode") ?? "require";
  if (!["disable", "allow", "prefer", "require", "verify-ca", "verify-full", "no-verify"].includes(sslmode))
    throw new HttpError(400, "Invalid sslmode.");
  return { host, port, user, password: decodeURIComponent(url.password), database, sslmode };
}

function ipv4Blocked(ip: string): boolean {
  const [a = 0, b = 0, c = 0] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast and reserved
  );
}

/** True for addresses a server-side connection must not reach by default. */
export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return ipv4Blocked(ip);
  if (kind !== 6) return true;
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^(?:0*:)*:?ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Blocked(mapped[1]!);
  if (v6 === "::" || v6 === "::1") return true;
  const first = parseInt(v6.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // unique local fc00::/7
    (first & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (first & 0xff00) === 0xff00 || // multicast
    v6.startsWith("64:ff9b:") // NAT64 can reach private IPv4
  );
}

async function defaultResolve(host: string): Promise<string[]> {
  if (isIP(host)) return [host];
  try {
    return (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
  } catch {
    throw new HttpError(400, `Couldn't resolve the host “${host.slice(0, 100)}”.`);
  }
}

async function defaultCreateClient(config: PgConnectConfig): Promise<PgClientLike> {
  const { Client } = await import("pg");
  return new Client(config);
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

/** Postgres returns text[] from array_agg; node-pg parses it, but be lenient. */
function asArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(str);
  const s = str(v);
  if (!s.startsWith("{")) return [];
  return s
    .slice(1, -1)
    .split(",")
    .map((x) => x.replace(/^"|"$/g, ""));
}

export interface CatalogRows {
  enums: Record<string, unknown>[];
  tables: Record<string, unknown>[];
  columns: Record<string, unknown>[];
  constraints: Record<string, unknown>[];
  indexes: Record<string, unknown>[];
  comments: Record<string, unknown>[];
}

/** Renders catalog rows as DDL the SQL importer understands. */
export function catalogToDdl(rows: CatalogRows): string {
  const out: string[] = [];
  for (const e of rows.enums)
    out.push(`CREATE TYPE ${q(str(e.name))} AS ENUM (${asArray(e.labels).map(lit).join(", ")});`);

  const tableNames = new Set(rows.tables.map((t) => str(t.name)));
  const byTable = new Map<string, string[]>();
  for (const name of tableNames) byTable.set(name, []);
  for (const c of rows.columns) {
    const lines = byTable.get(str(c.table));
    if (!lines) continue;
    let line = `  ${q(str(c.name))} ${str(c.type)}`;
    if (c.identity === "a" || c.identity === "d")
      line += ` GENERATED ${c.identity === "a" ? "ALWAYS" : "BY DEFAULT"} AS IDENTITY`;
    else if (c.default != null && c.generated !== "s") line += ` DEFAULT ${str(c.default)}`;
    if (c.not_null === true) line += " NOT NULL";
    lines.push(line);
  }
  const foreignKeys: string[] = [];
  for (const k of rows.constraints) {
    const table = str(k.table);
    const lines = byTable.get(table);
    if (!lines) continue;
    const def = `CONSTRAINT ${q(str(k.name))} ${str(k.def)}`;
    if (k.type === "f") foreignKeys.push(`ALTER TABLE ${q(table)} ADD ${def};`);
    else lines.push(`  ${def}`);
  }
  for (const [name, lines] of byTable) out.push(`CREATE TABLE ${q(name)} (\n${lines.join(",\n")}\n);`);
  out.push(...foreignKeys);
  for (const i of rows.indexes) if (tableNames.has(str(i.table))) out.push(`${str(i.def)};`);
  for (const c of rows.comments)
    if (tableNames.has(str(c.table)) && c.comment != null)
      out.push(`COMMENT ON COLUMN ${q(str(c.table))}.${q(str(c.column))} IS ${lit(str(c.comment))};`);
  return out.join("\n\n") + "\n";
}

const SQL = {
  enums: `SELECT t.typname AS name, array_agg(e.enumlabel ORDER BY e.enumsortorder)::text[] AS labels
    FROM pg_catalog.pg_type t
    JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = $1 GROUP BY t.typname ORDER BY t.typname LIMIT 500`,
  tables: `SELECT c.relname AS name, c.reltuples::bigint AS row_estimate
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    ORDER BY c.relname LIMIT ${MAX_TABLES + 1}`,
  columns: `SELECT c.relname AS "table", a.attname AS name,
      pg_catalog.format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null,
      pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS "default", a.attidentity AS identity, a.attgenerated AS generated
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') AND NOT c.relispartition AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY c.relname, a.attnum LIMIT 20000`,
  constraints: `SELECT c.relname AS "table", con.conname AS name, con.contype AS type,
      pg_catalog.pg_get_constraintdef(con.oid, true) AS def
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND con.contype IN ('p', 'u', 'f', 'c') AND NOT c.relispartition
    ORDER BY c.relname, con.contype, con.conname LIMIT 20000`,
  indexes: `SELECT c.relname AS "table", pg_catalog.pg_get_indexdef(i.indexrelid) AS def
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class c ON c.oid = i.indrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND NOT i.indisprimary AND NOT c.relispartition
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint k WHERE k.conindid = i.indexrelid)
    ORDER BY c.relname LIMIT 5000`,
  comments: `SELECT c.relname AS "table", a.attname AS "column", pg_catalog.col_description(c.oid, a.attnum) AS comment
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
      AND pg_catalog.col_description(c.oid, a.attnum) IS NOT NULL
    LIMIT 5000`,
} as const;

/** Friendly message for a pg / network error; never includes the connection string. */
function connectionError(e: unknown): HttpError {
  const err = e as { code?: string; message?: string };
  const code = err?.code ?? "";
  const messages: Record<string, string> = {
    "28P01": "The database rejected the user name or password.",
    "28000": "The database refused this connection (check pg_hba / allowed IPs).",
    "3D000": "That database doesn't exist.",
    "57014": "The database took too long to answer.",
    ECONNREFUSED: "The database refused the connection. Check the host and port.",
    ETIMEDOUT: "Timed out connecting to the database.",
    ENOTFOUND: "Couldn't resolve the database host.",
    EHOSTUNREACH: "The database host is unreachable.",
  };
  if (messages[code]) return new HttpError(400, messages[code]);
  const msg = err?.message ?? "";
  if (/timeout/i.test(msg)) return new HttpError(400, "Timed out connecting to the database.");
  if (/ssl|tls|certificate/i.test(msg))
    return new HttpError(
      400,
      "The TLS handshake failed. Try ?sslmode=require, or sslmode=disable for a local database.",
    );
  return new HttpError(400, "Couldn't read the database schema.");
}

/** Connects read-only, reads one schema's catalog and returns it as DDL. */
export async function introspectPostgres(opts: IntrospectOptions): Promise<IntrospectResult> {
  const parts = parseConnectionString(opts.connectionString);
  const schema = opts.schema?.trim() || "public";
  if (!SCHEMA_NAME_RE.test(schema)) throw new HttpError(400, "Invalid schema name.");

  const addresses = await (opts.resolve ?? defaultResolve)(parts.host);
  if (addresses.length === 0) throw new HttpError(400, "Couldn't resolve the database host.");
  if (!opts.allowPrivate && addresses.some(isBlockedAddress))
    throw new HttpError(400, "That host resolves to a private or local address, which isn't allowed.");

  const verify = parts.sslmode === "verify-ca" || parts.sslmode === "verify-full";
  const config: PgConnectConfig = {
    host: addresses[0]!,
    port: parts.port,
    user: parts.user,
    password: parts.password,
    database: parts.database,
    ssl:
      parts.sslmode === "disable" || parts.sslmode === "allow"
        ? false
        : { rejectUnauthorized: verify, ...(isIP(parts.host) ? {} : { servername: parts.host }) },
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    query_timeout: STATEMENT_TIMEOUT_MS + 2_000,
    application_name: "draftdb-introspect",
  };

  const client = await (opts.createClient ?? defaultCreateClient)(config);
  try {
    await client.connect();
    await client.query("BEGIN TRANSACTION READ ONLY");
    const run = async (sql: string) => (await client.query(sql, [schema])).rows;
    const rows: CatalogRows = {
      enums: await run(SQL.enums),
      tables: await run(SQL.tables),
      columns: await run(SQL.columns),
      constraints: await run(SQL.constraints),
      indexes: await run(SQL.indexes),
      comments: await run(SQL.comments),
    };
    await client.query("ROLLBACK");
    if (rows.tables.length === 0) throw new HttpError(422, `No tables found in the “${schema}” schema.`);
    if (rows.tables.length > MAX_TABLES)
      throw new HttpError(
        422,
        `That schema has more than ${MAX_TABLES} tables, which is more than DraftDB can import.`,
      );
    return { ddl: catalogToDdl(rows), tables: rows.tables.length, schema, rowEstimates: rowEstimates(rows.tables) };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw connectionError(e);
  } finally {
    await client.end().catch(() => undefined);
  }
}
