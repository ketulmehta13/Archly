import { z } from "zod";
import { ImportError, importSchema } from "@/core/import";
import { authed, route } from "@/server/api";
import { clientIp, enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { introspectPostgres, SCHEMA_NAME_RE } from "@/server/introspect/postgres";
import { createRateLimiter } from "@/server/rate-limit";

/**
 * POST /api/import/postgres — read a live PostgreSQL schema (read-only) and
 * return it as a DraftDB schema. Signed-in users only; the connection string
 * is used for this request and never stored or logged.
 */

export const maxDuration = 30;

const perMinute = createRateLimiter({ limit: 5, windowMs: 60_000 });
const perDay = createRateLimiter({ limit: 40, windowMs: 24 * 60 * 60_000 });
const perIp = createRateLimiter({ limit: 10, windowMs: 60_000 });

const bodySchema = z.strictObject({
  connectionString: z.string().trim().min(12).max(2_000),
  schema: z.string().trim().regex(SCHEMA_NAME_RE, "Invalid schema name.").optional(),
});

/** Private / loopback hosts are only reachable in development or when explicitly enabled. */
const allowPrivate = () => process.env.LIVE_IMPORT_ALLOW_PRIVATE === "1" || process.env.NODE_ENV === "development";

export const POST = route(async (req) => {
  const { user } = await authed(req);
  enforceRateLimit(perIp, clientIp(req), "database imports");
  enforceRateLimit(perMinute, user.id, "database imports");
  enforceRateLimit(perDay, user.id, "database imports");
  const body = await readJson(req, bodySchema, 4_000);

  const live = await introspectPostgres({
    connectionString: body.connectionString,
    schema: body.schema,
    allowPrivate: allowPrivate(),
  });
  try {
    const r = importSchema(live.ddl, "sql", "postgres");
    return json({
      schema: r.schema,
      warnings: r.warnings.slice(0, 100),
      skipped: r.skipped,
      source: { schema: live.schema, tables: live.tables, rowEstimates: live.rowEstimates },
    });
  } catch (e) {
    if (e instanceof ImportError) throw new HttpError(422, e.message);
    throw e;
  }
});
