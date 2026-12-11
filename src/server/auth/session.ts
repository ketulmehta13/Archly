import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless sessions: an HMAC-SHA256-signed token in an httpOnly cookie.
 * Payload: { uid, exp }. The secret comes from AUTH_SECRET (required in
 * production); development falls back to a fixed, clearly-insecure value.
 */

export const SESSION_COOKIE = "archly_session";
/** Cookie names used before the rename. Still accepted when reading, cleared on sign-out, never set. */
export const LEGACY_SESSION_COOKIES = ["dd_session"] as const;
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export class AuthConfigError extends Error {}

const DEV_SECRET = "draftdb-dev-only-insecure-secret-change-me";

type Env = Record<string, string | undefined>;

export function authSecret(env: Env = process.env): string {
  const s = env.AUTH_SECRET;
  if (s && s.length >= 32) return s;
  if (env.NODE_ENV === "production")
    throw new AuthConfigError("AUTH_SECRET must be set (at least 32 characters) in production.");
  return DEV_SECRET;
}

const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

export function createSessionToken(uid: string, secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ uid, exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS })).toString(
    "base64url",
  );
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySessionToken(token: string | undefined, secret: string, now = Date.now()): string | null {
  if (!token || token.length > 1024) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { uid?: unknown; exp?: unknown };
    if (typeof uid !== "string" || typeof exp !== "number" || exp * 1000 < now) return null;
    return uid;
  } catch {
    return null;
  }
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

const secureFlag = (env: Env) => (env.NODE_ENV === "production" ? "; Secure" : "");

export function sessionCookie(token: string, env: Env = process.env): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secureFlag(env)}`;
}

export function clearedSessionCookie(env: Env = process.env, name: string = SESSION_COOKIE): string {
  return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag(env)}`;
}

/** Set-Cookie headers that clear the session under its current and legacy names. */
export function clearedSessionHeaders(env: Env = process.env): Headers {
  const headers = new Headers();
  for (const name of [SESSION_COOKIE, ...LEGACY_SESSION_COOKIES]) headers.append("Set-Cookie", clearedSessionCookie(env, name));
  return headers;
}

/** The first session token (current name first, then legacy names) that verifies. */
export function pickSessionUid(read: (name: string) => string | undefined, secret: string, now = Date.now()): string | null {
  for (const name of [SESSION_COOKIE, ...LEGACY_SESSION_COOKIES]) {
    const uid = verifySessionToken(read(name), secret, now);
    if (uid) return uid;
  }
  return null;
}
