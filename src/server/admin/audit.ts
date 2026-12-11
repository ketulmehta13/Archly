import { randomBytes } from "node:crypto";
import type { AuditRecord, Db, UserRecord } from "@/server/db/types";

/**
 * The audit log: who did what to which record. Written by every admin action
 * and by account events that change access or money (plan changes, upgrade
 * requests, ownership transfers, role changes). Failures to write are logged
 * but never undo the action itself.
 */

export type Actor = Pick<UserRecord, "id" | "email"> | null;

export async function audit(db: Db, actor: Actor, action: string, target: string, detail?: string): Promise<void> {
  const record: AuditRecord = {
    id: `aud_${randomBytes(12).toString("base64url")}`,
    actorId: actor?.id ?? null,
    actorEmail: actor?.email ?? "system",
    action,
    target,
    ...(detail ? { detail: detail.slice(0, 500) } : {}),
    createdAt: Date.now(),
  };
  try {
    await db.audit.insert(record);
  } catch (e) {
    console.error("[audit] write failed:", e instanceof Error ? e.message : e);
  }
}

export async function listAudit(
  db: Db,
  filter: { action?: string; actorId?: string } = {},
  limit = 500,
): Promise<AuditRecord[]> {
  const query: Partial<AuditRecord> = {};
  if (filter.action) query.action = filter.action;
  if (filter.actorId) query.actorId = filter.actorId;
  return db.audit.find(query, { sort: { field: "createdAt", dir: -1 }, limit });
}
