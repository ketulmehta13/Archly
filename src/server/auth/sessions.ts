import { randomBytes } from "node:crypto";
import type { Db, SessionRecord, UserRecord } from "@/server/db/types";
import { clientIp, HttpError } from "@/server/http";
import { authSecret, createSessionToken } from "./session";
import type { SessionClaims } from "./session";

/**
 * Stored sessions: one row per signed-in browser, named by the `sid` in the
 * session cookie. They power Settings → Security (list, sign out one, log out
 * other devices). The cookie stays signed, so a stolen database row cannot be
 * turned into a session; the row only decides whether a valid cookie still counts.
 */

const sid = () => `ses_${randomBytes(12).toString("base64url")}`;
/** lastSeenAt is refreshed at most this often per session. */
const TOUCH_MS = 5 * 60_000;

/** "203.0.113.x": enough to recognise a network, not to locate a person. */
export function maskIp(ip: string): string {
  if (!ip || ip === "unknown" || ip === "::1" || ip.startsWith("127.")) return "";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return maskIp(mapped[1]!);
  if (ip.includes(":")) return ip.split(":").filter(Boolean).slice(0, 3).join(":") + ":…";
  const parts = ip.split(".");
  return parts.length === 4 ? `${parts.slice(0, 3).join(".")}.x` : "";
}

/** Records a new session for `user` and returns the signed cookie value. */
export async function startSession(db: Db, user: Pick<UserRecord, "id">, req: Request, now = Date.now()): Promise<string> {
  const record: SessionRecord = {
    id: sid(),
    userId: user.id,
    userAgent: (req.headers.get("user-agent") ?? "").slice(0, 300),
    ip: maskIp(clientIp(req)),
    lastSeenAt: now,
    revokedAt: null,
    createdAt: now,
  };
  await db.sessions.insert(record);
  return createSessionToken(user.id, authSecret(), now, record.id);
}

/**
 * Whether a verified cookie still counts: its stored session (if it names one)
 * exists, belongs to the user and isn't revoked; a cookie without a session id
 * (signed before sessions were stored) is valid unless issued before the user
 * last logged out other devices.
 */
export async function sessionIsLive(db: Db, user: UserRecord, claims: SessionClaims, now = Date.now()): Promise<boolean> {
  if (!claims.sid) return !(user.sessionsRevokedBefore && claims.issuedAt < user.sessionsRevokedBefore);
  const session = await db.sessions.findOne({ id: claims.sid });
  if (!session || session.userId !== user.id || session.revokedAt) return false;
  if (now - session.lastSeenAt > TOUCH_MS)
    db.sessions.update({ id: session.id }, { lastSeenAt: now }).catch(() => undefined); // best effort
  return true;
}

export interface SessionDTO {
  id: string;
  device: string;
  ip: string;
  lastSeenAt: number;
  createdAt: number;
  current: boolean;
}

/** "Chrome on Windows" from a user agent; good enough to recognise your own devices. */
export function describeDevice(ua: string): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} on ${os}` : browser;
}

export async function listSessions(db: Db, user: UserRecord, currentSid: string | undefined): Promise<SessionDTO[]> {
  const rows = await db.sessions.find({ userId: user.id, revokedAt: null }, { sort: { field: "lastSeenAt", dir: -1 }, limit: 50 });
  return rows.map((s) => ({
    id: s.id,
    device: describeDevice(s.userAgent),
    ip: s.ip,
    lastSeenAt: s.lastSeenAt,
    createdAt: s.createdAt,
    current: s.id === currentSid,
  }));
}

export async function revokeSession(db: Db, user: UserRecord, id: string, now = Date.now()): Promise<void> {
  const session = await db.sessions.findOne({ id });
  if (!session || session.userId !== user.id) throw new HttpError(404, "Session not found.");
  if (!session.revokedAt) await db.sessions.update({ id }, { revokedAt: now });
}

/**
 * Signs out every browser but this one: every stored session except `keepSid`,
 * plus any older cookie without a stored session. Returns how many were ended.
 */
export async function revokeOtherSessions(db: Db, user: UserRecord, keepSid: string | undefined, now = Date.now()): Promise<number> {
  let n = 0;
  for (const s of await db.sessions.find({ userId: user.id, revokedAt: null })) {
    if (s.id === keepSid) continue;
    await db.sessions.update({ id: s.id }, { revokedAt: now });
    n++;
  }
  await db.users.update({ id: user.id }, { sessionsRevokedBefore: now });
  return n;
}
