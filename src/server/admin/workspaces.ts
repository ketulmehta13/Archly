import { findPlan } from "@/core/plans";
import type { PlanId, PlanLimits } from "@/core/plans";
import { listPlans, monthKey, workspacePlan } from "@/server/billing/service";
import type { Db, WorkspaceRole } from "@/server/db/types";
import { HttpError } from "@/server/http";

/** Admin → Workspaces: every workspace with its owner, plan, members and usage; one workspace in detail. */

const MAX_ROWS = 2000;

export interface AdminWorkspaceRow {
  id: string;
  name: string;
  personal: boolean;
  ownerEmail: string;
  ownerName: string;
  plan: PlanId;
  status: "active" | "suspended";
  members: number;
  projects: number;
  /** AI requests this month by the workspace's members. */
  aiRequests: number;
  hasOverrides: boolean;
  createdAt: number;
}

export async function listWorkspaces(db: Db, now = Date.now()): Promise<AdminWorkspaceRow[]> {
  const [workspaces, members, users, projects, usage, plans] = await Promise.all([
    db.workspaces.find({}, { sort: { field: "createdAt", dir: -1 }, limit: MAX_ROWS }),
    db.members.find({}, { limit: MAX_ROWS * 4 }),
    db.users.find({}, { limit: MAX_ROWS * 2 }),
    db.projects.find({}, { limit: MAX_ROWS * 10 }),
    db.usage.find({ month: monthKey(now) }, { limit: MAX_ROWS * 2 }),
    listPlans(db),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const aiByUser = new Map(usage.map((u) => [u.userId, u.aiRequests]));
  return workspaces.map((w) => {
    const owner = userById.get(w.ownerId);
    const memberIds = members.filter((m) => m.workspaceId === w.id).map((m) => m.userId);
    return {
      id: w.id,
      name: w.name,
      personal: Boolean(w.personal),
      ownerEmail: owner?.email ?? "(deleted account)",
      ownerName: owner?.name ?? "",
      plan: findPlan(plans, w.plan).id,
      status: w.status === "suspended" ? "suspended" : "active",
      members: memberIds.length,
      projects: projects.filter((p) => p.workspaceId === w.id).length,
      aiRequests: memberIds.reduce((n, id) => n + (aiByUser.get(id) ?? 0), 0),
      hasOverrides: Object.keys(w.limits ?? {}).length > 0,
      createdAt: w.createdAt,
    };
  });
}

export interface AdminWorkspaceDetail {
  workspace: AdminWorkspaceRow & { planSince: number | null };
  /** The limits in force (plan, demo switch and overrides combined), and the overrides alone. */
  limits: PlanLimits;
  overrides: Partial<PlanLimits>;
  members: { userId: string; name: string; email: string; role: WorkspaceRole; aiRequests: number; joinedAt: number }[];
  projects: { id: string; name: string; updatedAt: number; versions: number }[];
}

export async function workspaceDetail(db: Db, id: string, now = Date.now()): Promise<AdminWorkspaceDetail> {
  const w = await db.workspaces.findOne({ id });
  if (!w) throw new HttpError(404, "Workspace not found.");
  const row = (await listWorkspaces(db, now)).find((r) => r.id === id);
  const month = monthKey(now);
  const members = [];
  for (const m of await db.members.find({ workspaceId: id })) {
    const u = await db.users.findOne({ id: m.userId });
    members.push({
      userId: m.userId,
      name: u?.name ?? "",
      email: u?.email ?? "(deleted account)",
      role: m.role,
      aiRequests: (await db.usage.findOne({ id: `${m.userId}:${month}` }))?.aiRequests ?? 0,
      joinedAt: m.createdAt,
    });
  }
  const projects = (await db.projects.find({ workspaceId: id }, { sort: { field: "updatedAt", dir: -1 }, limit: 200 })).map((p) => ({
    id: p.id,
    name: p.name,
    updatedAt: p.updatedAt,
    versions: p.latestVersion,
  }));
  const plan = await workspacePlan(db, w);
  return {
    workspace: { ...row!, planSince: w.planSince ?? null },
    limits: plan.limits,
    overrides: w.limits ?? {},
    members,
    projects,
  };
}
