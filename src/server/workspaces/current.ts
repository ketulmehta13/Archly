import "server-only";
import { readCookie } from "@/server/auth/session";
import type { Db, UserRecord } from "@/server/db/types";
import { resolveWorkspace } from "./service";

/**
 * The workspace a user is working in, remembered in a cookie. The cookie only
 * holds an id: membership is checked on every request, so a stale or forged
 * id simply falls back to the user's personal workspace.
 */

export const WORKSPACE_COOKIE = "archly_ws";
const MAX_AGE = 365 * 24 * 60 * 60;

export function workspaceCookie(id: string, env: Record<string, string | undefined> = process.env): string {
  const secure = env.NODE_ENV === "production" ? "; Secure" : "";
  return `${WORKSPACE_COOKIE}=${encodeURIComponent(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure}`;
}

/** Current workspace for a route handler request. */
export function requestWorkspace(req: Request, db: Db, user: UserRecord) {
  return resolveWorkspace(db, user, readCookie(req.headers.get("cookie"), WORKSPACE_COOKIE));
}

/** Current workspace for a server component. */
export async function pageWorkspace(db: Db, user: UserRecord) {
  const { cookies } = await import("next/headers");
  return resolveWorkspace(db, user, (await cookies()).get(WORKSPACE_COOKIE)?.value);
}
