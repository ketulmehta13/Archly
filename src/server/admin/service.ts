import { findPlan } from "@/core/plans";
import type { PlanId } from "@/core/plans";
import { isAdmin, isVerified } from "@/server/account/service";
import { requireUser } from "@/server/auth";
import { adminSetPlan, listPlans, monthKey, toUpgradeDTO } from "@/server/billing/service";
import type { UpgradeDTO } from "@/server/billing/service";
import { getDb } from "@/server/db";
import type { Db, UpgradeStatus, UserRecord } from "@/server/db/types";
import { HttpError } from "@/server/http";
import { audit } from "./audit";
import { ensurePersonalWorkspace } from "@/server/workspaces/service";

/**
 * The admin area. Admins are users with role "admin" (set with
 * `npm run make-admin -- <email>`). Non-admins get a 404 from every admin
 * route, so the area isn't advertised. Every change is written to the audit log.
 */

/** Large enough for an early-stage product; lists are filtered and paged in memory. */
const MAX_ROWS = 5000;

export async function requireAdmin(req: Request): Promise<{ admin: UserRecord; db: Db }> {
  const admin = await requireUser(req);
  if (!isAdmin(admin)) throw new HttpError(404, "Not found.");
  return { admin, db: await getDb() };
}

export interface AdminOverview {
  users: { total: number; new7d: number; new30d: number; verified: number; admins: number };
  workspaces: { total: number; byPlan: Record<PlanId, number> };
  projects: { total: number; updated7d: number };
  ai: { month: string; requests: number; activeUsers: number };
  upgrades: { pending: number };
  signups: { day: string; count: number }[];
  recentUsers: { id: string; name: string; email: string; createdAt: number }[];
}

const DAY = 24 * 60 * 60_000;

export async function overview(db: Db, now = Date.now()): Promise<AdminOverview> {
  const [users, workspaces, projects, usage, pending] = await Promise.all([
    db.users.find({}, { limit: MAX_ROWS }),
    db.workspaces.find({}, { limit: MAX_ROWS }),
    db.projects.find({}, { limit: MAX_ROWS }),
    db.usage.find({ month: monthKey(now) }, { limit: MAX_ROWS }),
    db.upgrades.count({ status: "pending" }),
  ]);
  const plans = await listPlans(db);
  const byPlan = Object.fromEntries(plans.map((p) => [p.id, 0])) as Record<PlanId, number>;
  for (const w of workspaces) byPlan[findPlan(plans, w.plan).id]++;
  const days = Array.from({ length: 14 }, (_, i) => new Date(now - (13 - i) * DAY).toISOString().slice(0, 10));
  return {
    users: {
      total: users.length,
      new7d: users.filter((u) => u.createdAt > now - 7 * DAY).length,
      new30d: users.filter((u) => u.createdAt > now - 30 * DAY).length,
      verified: users.filter(isVerified).length,
      admins: users.filter(isAdmin).length,
    },
    workspaces: { total: workspaces.length, byPlan },
    projects: { total: projects.length, updated7d: projects.filter((p) => p.updatedAt > now - 7 * DAY).length },
    ai: {
      month: monthKey(now),
      requests: usage.reduce((n, u) => n + u.aiRequests, 0),
      activeUsers: usage.filter((u) => u.aiRequests > 0).length,
    },
    upgrades: { pending },
    signups: days.map((day) => ({
      day,
      count: users.filter((u) => new Date(u.createdAt).toISOString().slice(0, 10) === day).length,
    })),
    recentUsers: [...users]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 6)
      .map((u) => ({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt })),
  };
}

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  createdAt: number;
  lastLoginAt: number | null;
  emailVerified: boolean;
  isAdmin: boolean;
  status: "active" | "suspended";
  plan: PlanId;
  personalWorkspaceId: string | null;
  workspaces: number;
  projects: number;
  aiRequests: number;
}

export async function listUsers(db: Db, now = Date.now()): Promise<AdminUserRow[]> {
  const [users, workspaces, members, projects, usage] = await Promise.all([
    db.users.find({}, { sort: { field: "createdAt", dir: -1 }, limit: MAX_ROWS }),
    db.workspaces.find({}, { limit: MAX_ROWS }),
    db.members.find({}, { limit: MAX_ROWS * 4 }),
    db.projects.find({}, { limit: MAX_ROWS * 4 }),
    db.usage.find({ month: monthKey(now) }, { limit: MAX_ROWS }),
  ]);
  const plans = await listPlans(db);
  return users.map((u) => {
    const personal = workspaces.find((w) => w.ownerId === u.id && w.personal);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt ?? null,
      emailVerified: isVerified(u),
      isAdmin: isAdmin(u),
      status: u.status === "suspended" ? "suspended" : "active",
      plan: findPlan(plans, personal?.plan).id,
      personalWorkspaceId: personal?.id ?? null,
      workspaces: members.filter((m) => m.userId === u.id).length,
      projects: projects.filter((p) => p.ownerId === u.id).length,
      aiRequests: usage.find((x) => x.userId === u.id)?.aiRequests ?? 0,
    };
  });
}

export async function updateUser(
  db: Db,
  admin: UserRecord,
  id: string,
  patch: { emailVerified?: boolean; isAdmin?: boolean; plan?: PlanId; status?: "active" | "suspended" },
): Promise<void> {
  const user = await db.users.findOne({ id });
  if (!user) throw new HttpError(404, "User not found.");
  if (patch.isAdmin === false && id === admin.id) throw new HttpError(400, "You can't remove your own admin access.");
  const set: Partial<UserRecord> = {};
  if (patch.emailVerified !== undefined) {
    set.emailVerified = patch.emailVerified;
    if (patch.emailVerified) set.verifiedAt = Date.now();
  }
  if (patch.isAdmin !== undefined) set.role = patch.isAdmin ? "admin" : "user";
  if (patch.status !== undefined) {
    if (patch.status === "suspended" && id === admin.id) throw new HttpError(400, "You can't suspend your own account.");
    set.status = patch.status;
  }
  if (Object.keys(set).length) {
    await db.users.update({ id }, set);
    await audit(db, admin, "admin.user_updated", `user:${id}`, JSON.stringify(set));
  }
  if (patch.plan) {
    // Created here if they haven't opened Projects yet, exactly as their first visit would.
    const personal = await ensurePersonalWorkspace(db, user);
    await adminSetPlan(db, admin, personal.id, patch.plan);
  }
}

export interface AdminUpgradeRow extends UpgradeDTO {
  workspaceName: string;
  userName: string;
  userEmail: string;
}

export async function listUpgrades(db: Db, status?: UpgradeStatus): Promise<AdminUpgradeRow[]> {
  const rows = await db.upgrades.find(status ? { status } : {}, { sort: { field: "createdAt", dir: -1 }, limit: MAX_ROWS });
  const out: AdminUpgradeRow[] = [];
  for (const r of rows) {
    const [w, u] = await Promise.all([db.workspaces.findOne({ id: r.workspaceId }), db.users.findOne({ id: r.userId })]);
    out.push({
      ...toUpgradeDTO(r),
      workspaceName: w?.name ?? "(deleted workspace)",
      userName: u?.name ?? "(deleted user)",
      userEmail: u?.email ?? "",
    });
  }
  return out;
}

// ---------------------------------------------------------------- moderation

export interface AdminShareRow {
  id: string;
  projectId: string;
  projectName: string;
  ownerEmail: string;
  role: "view" | "comment";
  createdAt: number;
}

/** Every live public link, so an admin can withdraw one that shares something it shouldn't. */
export async function listShares(db: Db): Promise<AdminShareRow[]> {
  const shares = (await db.shares.find({}, { sort: { field: "createdAt", dir: -1 }, limit: MAX_ROWS })).filter((s) => !s.revokedAt);
  const rows: AdminShareRow[] = [];
  for (const s of shares) {
    const project = await db.projects.findOne({ id: s.projectId });
    if (!project) continue;
    const owner = await db.users.findOne({ id: project.ownerId });
    rows.push({
      id: s.id,
      projectId: s.projectId,
      projectName: project.name,
      ownerEmail: owner?.email ?? "",
      role: s.role,
      createdAt: s.createdAt,
    });
  }
  return rows;
}

export async function revokeShare(db: Db, admin: UserRecord, id: string): Promise<void> {
  const share = await db.shares.findOne({ id });
  if (!share || share.revokedAt) throw new HttpError(404, "Link not found.");
  await db.shares.update({ id }, { revokedAt: Date.now() });
  await audit(db, admin, "moderation.share_revoked", `project:${share.projectId}`, share.id);
}
