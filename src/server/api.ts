import "server-only";
import { z } from "zod";
import { AuthConfigError, requireUser } from "@/server/auth";
import { DbConfigError, getDb } from "@/server/db";
import type { Db, UserRecord } from "@/server/db";
import { errorResponse, HttpError } from "@/server/http";

/**
 * Route-handler plumbing: consistent JSON errors, a same-origin check on
 * state-changing requests (defence in depth on top of SameSite=Lax cookies),
 * and config errors (no database / no AUTH_SECRET) mapped to 503.
 */

type Ctx<P> = { params: Promise<P> };

function safeHost(url: string | undefined | null) {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients; cookies are SameSite=Lax anyway
  const host = safeHost(origin);
  const allowed = new Set(
    [req.headers.get("x-forwarded-host"), req.headers.get("host"), safeHost(req.url), safeHost(process.env.APP_BASE_URL)]
      .flatMap((h) => (h ? h.split(",").map((x) => x.trim()) : [])),
  );
  if (!host || !allowed.has(host)) throw new HttpError(403, "Cross-origin request refused.");
}

function mapError(e: unknown): unknown {
  if (e instanceof DbConfigError || e instanceof AuthConfigError) {
    console.error(`[config] ${e.message}`);
    return new HttpError(503, "The server is not fully configured yet. Try again later.");
  }
  return e;
}

/** Wraps a handler: errors become JSON responses; mutating methods get the origin check. */
export function route<P = Record<string, never>>(fn: (req: Request, params: P) => Promise<Response>) {
  return async (req: Request, ctx: Ctx<P>): Promise<Response> => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") assertSameOrigin(req);
      const params = ((await ctx?.params) ?? {}) as P;
      const res = await fn(req, params);
      res.headers.set("Cache-Control", "no-store");
      return res;
    } catch (e) {
      return errorResponse(mapError(e));
    }
  };
}

/** The signed-in user and the database, or 401. */
export async function authed(req: Request): Promise<{ user: UserRecord; db: Db }> {
  const user = await requireUser(req);
  return { user, db: await getDb() };
}

export const revisionField = z.number().int().nonnegative().optional();

export const positionsSchema = z
  .record(z.string().max(64), z.strictObject({ x: z.number().finite(), y: z.number().finite() }))
  .refine((p) => Object.keys(p).length <= 5000, "Too many positions.");
