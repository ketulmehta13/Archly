import "server-only";
import { getDb } from "@/server/db";
import type { UserRecord } from "@/server/db";
import { HttpError } from "@/server/http";
import { authSecret, readCookie, SESSION_COOKIE, verifySessionToken } from "./session";

export * from "./session";
export { hashPassword, verifyPassword, DUMMY_HASH } from "./password";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
}

export const publicUser = (u: UserRecord): PublicUser => ({ id: u.id, email: u.email, name: u.name });

async function userFromToken(token: string | undefined): Promise<UserRecord | null> {
  const uid = verifySessionToken(token, authSecret());
  if (!uid) return null;
  const db = await getDb();
  return db.users.findOne({ id: uid });
}

/** The signed-in user for a route handler request, or null. */
export function sessionUser(req: Request): Promise<UserRecord | null> {
  return userFromToken(readCookie(req.headers.get("cookie"), SESSION_COOKIE));
}

export async function requireUser(req: Request): Promise<UserRecord> {
  const user = await sessionUser(req);
  if (!user) throw new HttpError(401, "Sign in to continue.");
  return user;
}

/** The signed-in user for a server component (reads cookies via next/headers). */
export async function pageUser(): Promise<UserRecord | null> {
  const { cookies } = await import("next/headers");
  return userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
}
