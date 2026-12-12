import "server-only";
import { getDb } from "@/server/db";
import type { UserRecord } from "@/server/db";
import { HttpError } from "@/server/http";
import { authSecret, pickSession, readCookie } from "./session";
import { sessionIsLive } from "./sessions";

export * from "./session";
export { hashPassword, verifyPassword, DUMMY_HASH } from "./password";
export { consumeToken, issueToken } from "./tokens";
export { listSessions, revokeOtherSessions, revokeSession, startSession } from "./sessions";
export type { SessionDTO } from "./sessions";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
}

export const publicUser = (u: UserRecord): PublicUser => ({ id: u.id, email: u.email, name: u.name });

/** Reads the session from the current cookie, or a legacy-named one set before the rename. */
async function userFromCookies(read: (name: string) => string | undefined): Promise<UserRecord | null> {
  const claims = pickSession(read, authSecret());
  if (!claims) return null;
  const db = await getDb();
  const user = await db.users.findOne({ id: claims.uid });
  // A suspended account is signed out everywhere at its next request.
  if (!user || user.status === "suspended") return null;
  // A revoked session ("sign out this device" / "log out other devices") no longer counts.
  return (await sessionIsLive(db, user, claims)) ? user : null;
}

/** The signed-in user for a route handler request, or null. */
export function sessionUser(req: Request): Promise<UserRecord | null> {
  const header = req.headers.get("cookie");
  return userFromCookies((name) => readCookie(header, name));
}

/** The stored session id of this request's cookie (undefined for older cookies without one). */
export function currentSessionId(req: Request): string | undefined {
  const header = req.headers.get("cookie");
  return pickSession((name) => readCookie(header, name), authSecret())?.sid;
}

export async function requireUser(req: Request): Promise<UserRecord> {
  const user = await sessionUser(req);
  if (!user) throw new HttpError(401, "Sign in to continue.");
  return user;
}

/** The signed-in user for a server component (reads cookies via next/headers). */
export async function pageUser(): Promise<UserRecord | null> {
  const { cookies } = await import("next/headers");
  const jar = await cookies();
  return userFromCookies((name) => jar.get(name)?.value);
}
