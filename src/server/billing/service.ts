import { randomBytes } from "node:crypto";
import { DEFAULT_PLANS, effectivePlan, findPlan, limitLabel, PAID_PLANS_ENABLED, PLAN_IDS } from "@/core/plans";
import type { PlanDef, PlanId, PlanLimits } from "@/core/plans";
import { audit } from "@/server/admin/audit";
import type { Actor } from "@/server/admin/audit";
import { DuplicateKeyError } from "@/server/db/types";
import type { Db, PlanRecord, UpgradeRequestRecord, UserRecord, WorkspaceRecord } from "@/server/db/types";
import { HttpError } from "@/server/http";
import { paymentProvider } from "./payments";
import type { Checkout } from "./payments";

/**
 * Plans, limits and upgrades.
 *
 * Plans live in the database (seeded from DEFAULT_PLANS the first time they
 * are read, then editable by admins). A workspace's plan is `workspace.plan`;
 * a missing value means Free, so workspaces created before plans existed
 * simply start on Free. Limits are checked on the server where the action
 * happens; going over one answers 402 with `details.code = "plan_limit"`.
 */

const pid = (prefix: string) => `${prefix}_${randomBytes(12).toString("base64url")}`;

const toRecord = (p: PlanDef, now: number): PlanRecord => ({ ...p, createdAt: now, updatedAt: now });
const toPlanDef = (p: PlanRecord): PlanDef => ({
  id: p.id,
  name: p.name,
  tagline: p.tagline,
  priceMonthly: p.priceMonthly,
  limits: p.limits,
  features: p.features,
  ...(p.highlighted ? { highlighted: true } : {}),
  active: p.active,
});

/** Every plan in display order, inserting any default plan that is missing. */
export async function listPlans(db: Db): Promise<PlanDef[]> {
  const stored = await db.plans.find({});
  const now = Date.now();
  for (const def of DEFAULT_PLANS) {
    if (stored.some((p) => p.id === def.id)) continue;
    try {
      stored.push(await db.plans.insert(toRecord(def, now)));
    } catch (e) {
      if (!(e instanceof DuplicateKeyError)) throw e; // seeded concurrently
    }
  }
  const order = (id: string) => (PLAN_IDS as readonly string[]).indexOf(id);
  return stored.map(toPlanDef).sort((a, b) => order(a.id) - order(b.id));
}

/**
 * The plans shown on public pages (pricing): the active ones from the plans
 * table, or the built-in defaults if the database can't be reached (build time).
 */
export async function pagePlans(): Promise<PlanDef[]> {
  try {
    const { getDb } = await import("@/server/db");
    // Read-only: a page render never seeds the table (listPlans does that on first admin/billing use).
    const stored = (await (await getDb()).plans.find({})).map(toPlanDef);
    const plans = DEFAULT_PLANS.map((def) => stored.find((p) => p.id === def.id) ?? def);
    return plans.filter((p) => p.active);
  } catch {
    return DEFAULT_PLANS.filter((p) => p.active);
  }
}

/**
 * The workspace's plan with the limits actually enforced: the plan's (or the
 * demo's, see PAID_PLANS_ENABLED), then any admin override for this workspace.
 */
export async function workspacePlan(db: Db, workspace: Pick<WorkspaceRecord, "plan" | "limits">): Promise<PlanDef> {
  const plan = effectivePlan(findPlan(await listPlans(db), workspace.plan));
  const overrides = Object.fromEntries(Object.entries(workspace.limits ?? {}).filter(([, v]) => v !== undefined));
  return Object.keys(overrides).length ? { ...plan, limits: { ...plan.limits, ...overrides } } : plan;
}

/** Admin: override some of a workspace's limits (null = unlimited); pass `reset` to go back to the plan's. */
export async function adminSetWorkspaceLimits(
  db: Db,
  admin: UserRecord,
  workspaceId: string,
  limits: Partial<PlanLimits> | null,
): Promise<WorkspaceRecord> {
  const workspace = await db.workspaces.findOne({ id: workspaceId });
  if (!workspace) throw new HttpError(404, "Workspace not found.");
  const next = await db.workspaces.update({ id: workspaceId }, { limits: limits ?? {}, updatedAt: Date.now() });
  await audit(
    db,
    admin,
    "workspace.limits",
    `workspace:${workspaceId}`,
    limits && Object.keys(limits).length ? JSON.stringify(limits) : "reset to the plan's limits",
  );
  return next ?? workspace;
}

/** Admin: suspend (nothing in it can be opened or changed) or reactivate a workspace. */
export async function adminSetWorkspaceStatus(
  db: Db,
  admin: UserRecord,
  workspaceId: string,
  status: "active" | "suspended",
  reason = "",
): Promise<WorkspaceRecord> {
  const workspace = await db.workspaces.findOne({ id: workspaceId });
  if (!workspace) throw new HttpError(404, "Workspace not found.");
  const next = await db.workspaces.update({ id: workspaceId }, { status, updatedAt: Date.now() });
  await audit(db, admin, status === "suspended" ? "workspace.suspended" : "workspace.reactivated", `workspace:${workspaceId}`, reason.slice(0, 300));
  return next ?? workspace;
}

class PlanLimitError extends HttpError {
  constructor(message: string, limit: keyof PlanLimits, plan: PlanId) {
    super(402, message, { code: "plan_limit", limit, plan });
    this.name = "PlanLimitError";
  }
}

const upgradeHint = (plan: PlanDef) => (plan.id === "team" ? "" : " Upgrade the plan in Settings to get more.");

/** Throws when the workspace already has as many projects as its plan allows. */
export async function assertProjectQuota(db: Db, workspace: WorkspaceRecord): Promise<void> {
  const plan = await workspacePlan(db, workspace);
  const max = plan.limits.projects;
  if (max === null) return;
  if ((await db.projects.count({ workspaceId: workspace.id })) >= max)
    throw new PlanLimitError(
      `The ${plan.name} plan includes ${limitLabel(max)} project${max === 1 ? "" : "s"} per workspace.${upgradeHint(plan)}`,
      "projects",
      plan.id,
    );
}

/** Throws when adding `adding` more people (members plus open invites) would exceed the plan. */
export async function assertMemberQuota(db: Db, workspace: WorkspaceRecord, adding = 1): Promise<void> {
  const plan = await workspacePlan(db, workspace);
  const max = plan.limits.members;
  if (max === null) return;
  const members = await db.members.count({ workspaceId: workspace.id });
  const invites = (await db.invites.find({ workspaceId: workspace.id })).filter(
    (i) => !i.acceptedAt && i.expiresAt > Date.now(),
  ).length;
  if (members + invites + adding > max)
    throw new PlanLimitError(
      max === 1
        ? `The ${plan.name} plan is for one person.${upgradeHint(plan)}`
        : `The ${plan.name} plan includes up to ${max} members, counting open invites.${upgradeHint(plan)}`,
      "members",
      plan.id,
    );
}

/** Throws unless the workspace's plan includes the feature. */
async function assertFeature(db: Db, workspace: WorkspaceRecord, feature: "starterExport" | "githubIssues") {
  const plan = await workspacePlan(db, workspace);
  if (plan.limits[feature]) return;
  const what = feature === "starterExport" ? "The starter project export" : "Creating GitHub issues";
  throw new PlanLimitError(`${what} is not part of the ${plan.name} plan.${upgradeHint(plan)}`, feature, plan.id);
}

export const monthKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

export async function aiUsage(db: Db, userId: string, now = Date.now()): Promise<number> {
  return (await db.usage.findOne({ id: `${userId}:${monthKey(now)}` }))?.aiRequests ?? 0;
}

/**
 * Counts one AI request against the user's monthly allowance under `plan`, or
 * throws when it is used up. Compare-and-swap, so concurrent requests on
 * different instances cannot both take the last one.
 */
export async function takeAiRequest(db: Db, userId: string, plan: PlanDef, now = Date.now()): Promise<number> {
  const max = plan.limits.aiRequestsPerMonth;
  const id = `${userId}:${monthKey(now)}`;
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await db.usage.findOne({ id });
    if (!row) {
      if (max !== null && max <= 0) break;
      try {
        await db.usage.insert({ id, userId, month: monthKey(now), aiRequests: 1, createdAt: now });
        return 1;
      } catch (e) {
        if (e instanceof DuplicateKeyError) continue;
        throw e;
      }
    }
    if (max !== null && row.aiRequests >= max) break;
    if (await db.usage.update({ id, aiRequests: row.aiRequests }, { aiRequests: row.aiRequests + 1 }))
      return row.aiRequests + 1;
  }
  throw new PlanLimitError(
    `You've used the ${limitLabel(max)} AI requests in the ${plan.name} plan this month. They reset on the 1st.${upgradeHint(plan)}`,
    "aiRequestsPerMonth",
    plan.id,
  );
}

/** The plan that governs a user's own AI use: the best plan among workspaces they own. */
export async function userPlan(db: Db, userId: string): Promise<PlanDef> {
  const plans = await listPlans(db);
  const owned = await db.workspaces.find({ ownerId: userId });
  const rank = (id: string | undefined) => (PLAN_IDS as readonly string[]).indexOf(findPlan(plans, id).id);
  const best = owned.reduce<string | undefined>((acc, w) => (rank(w.plan) > rank(acc) ? w.plan : acc), undefined);
  return effectivePlan(findPlan(plans, best));
}

// ---------------------------------------------------------------- upgrades

export interface UpgradeDTO {
  id: string;
  workspaceId: string;
  fromPlan: PlanId;
  plan: PlanId;
  status: UpgradeRequestRecord["status"];
  note: string;
  createdAt: number;
  decidedAt: number | null;
  decisionNote: string;
}

export const toUpgradeDTO = (u: UpgradeRequestRecord): UpgradeDTO => ({
  id: u.id,
  workspaceId: u.workspaceId,
  fromPlan: u.fromPlan,
  plan: u.plan,
  status: u.status,
  note: u.note,
  createdAt: u.createdAt,
  decidedAt: u.decidedAt ?? null,
  decisionNote: u.decisionNote ?? "",
});

async function setWorkspacePlan(db: Db, actor: Actor, workspace: WorkspaceRecord, plan: PlanId, why: string) {
  await db.workspaces.update({ id: workspace.id }, { plan, planSince: Date.now(), updatedAt: Date.now() });
  await audit(db, actor, "workspace.plan", `workspace:${workspace.id}`, `${workspace.plan ?? "free"} → ${plan} (${why})`);
}

/**
 * The owner asks to move a workspace to another plan. Moving down to Free
 * happens at once; any other change becomes a pending request that the
 * payment provider (or, while it is a stub, an admin) completes.
 */
export async function requestPlanChange(
  db: Db,
  user: UserRecord,
  workspace: WorkspaceRecord,
  planId: string,
  note = "",
): Promise<{ applied: boolean; request: UpgradeDTO | null; checkout: Checkout | null }> {
  if (!PAID_PLANS_ENABLED) throw new HttpError(403, "Plans aren't available right now: everything is free to use.");
  const plans = await listPlans(db);
  const target = plans.find((p) => p.id === planId && p.active);
  if (!target) throw new HttpError(400, "That plan is not available.");
  const current = findPlan(plans, workspace.plan);
  if (target.id === current.id) throw new HttpError(400, `This workspace is already on the ${current.name} plan.`);

  if (target.priceMonthly === 0) {
    await setWorkspacePlan(db, user, workspace, target.id, "downgrade by owner");
    for (const u of await db.upgrades.find({ workspaceId: workspace.id, status: "pending" }))
      await db.upgrades.update({ id: u.id }, { status: "cancelled", decidedAt: Date.now() });
    return { applied: true, request: null, checkout: null };
  }

  if ((await db.upgrades.count({ workspaceId: workspace.id, status: "pending" })) > 0)
    throw new HttpError(409, "There is already a pending plan request for this workspace. Cancel it first.");

  const request: UpgradeRequestRecord = {
    id: pid("upg"),
    workspaceId: workspace.id,
    userId: user.id,
    fromPlan: current.id,
    plan: target.id,
    status: "pending",
    note: note.trim().slice(0, 500),
    paymentRef: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: Date.now(),
  };
  await db.upgrades.insert(request);
  await audit(db, user, "upgrade.requested", `workspace:${workspace.id}`, `${current.id} → ${target.id}`);
  const checkout = await paymentProvider().createCheckout({
    upgradeId: request.id,
    workspaceId: workspace.id,
    plan: target.id,
    amountInr: target.priceMonthly,
    email: user.email,
  });
  return { applied: false, request: toUpgradeDTO(request), checkout };
}

export async function cancelPlanRequest(db: Db, user: UserRecord, workspace: WorkspaceRecord, id: string) {
  const request = await db.upgrades.findOne({ id, workspaceId: workspace.id });
  if (!request || request.status !== "pending") throw new HttpError(404, "No pending request to cancel.");
  await db.upgrades.update({ id }, { status: "cancelled", decidedAt: Date.now(), decidedBy: user.id });
  await audit(db, user, "upgrade.cancelled", `workspace:${workspace.id}`, request.plan);
}

/** An admin approves (the workspace moves to the plan) or rejects a pending request. */
export async function decidePlanRequest(
  db: Db,
  admin: UserRecord,
  id: string,
  approve: boolean,
  decisionNote = "",
): Promise<UpgradeDTO> {
  const request = await db.upgrades.findOne({ id });
  if (!request) throw new HttpError(404, "Request not found.");
  if (request.status !== "pending") throw new HttpError(409, "This request was already decided.");
  const workspace = await db.workspaces.findOne({ id: request.workspaceId });
  if (!workspace) throw new HttpError(404, "The workspace no longer exists.");
  const next = await db.upgrades.update(
    { id, status: "pending" },
    {
      status: approve ? "approved" : "rejected",
      decidedBy: admin.id,
      decidedAt: Date.now(),
      decisionNote: decisionNote.trim().slice(0, 500),
    },
  );
  if (!next) throw new HttpError(409, "This request was already decided.");
  if (approve) await setWorkspacePlan(db, admin, workspace, request.plan, `request ${id} approved`);
  await audit(db, admin, approve ? "upgrade.approved" : "upgrade.rejected", `workspace:${workspace.id}`, request.plan);
  return toUpgradeDTO(next);
}

/** Admin override: put a workspace on any plan directly. */
export async function adminSetPlan(db: Db, admin: UserRecord, workspaceId: string, planId: string): Promise<void> {
  const workspace = await db.workspaces.findOne({ id: workspaceId });
  if (!workspace) throw new HttpError(404, "Workspace not found.");
  const plan = (await listPlans(db)).find((p) => p.id === planId);
  if (!plan) throw new HttpError(400, "Unknown plan.");
  await setWorkspacePlan(db, admin, workspace, plan.id, "set by admin");
}

/** Admin edit of a plan's price, limits, features or visibility. */
export async function updatePlan(
  db: Db,
  admin: UserRecord,
  id: string,
  patch: Partial<Pick<PlanDef, "name" | "tagline" | "priceMonthly" | "limits" | "features" | "active" | "highlighted">>,
): Promise<PlanDef> {
  await listPlans(db);
  if (id === "free" && patch.active === false)
    throw new HttpError(400, "The Free plan can't be hidden: every workspace falls back to it.");
  if (id === "free" && patch.priceMonthly !== undefined && patch.priceMonthly !== 0)
    throw new HttpError(400, "The Free plan must stay free.");
  const next = await db.plans.update({ id: id as PlanId }, { ...patch, updatedAt: Date.now() });
  if (!next) throw new HttpError(404, "Plan not found.");
  await audit(db, admin, "plan.updated", `plan:${id}`, Object.keys(patch).join(", "));
  return toPlanDef(next);
}

/** The workspace a project belongs to (after an access check, which adopts legacy projects). */
async function workspaceOfProject(db: Db, project: { workspaceId?: string }): Promise<WorkspaceRecord> {
  const workspace = project.workspaceId ? await db.workspaces.findOne({ id: project.workspaceId }) : null;
  if (!workspace) throw new HttpError(404, "Project not found.");
  return workspace;
}

export async function assertProjectFeature(
  db: Db,
  project: { workspaceId?: string },
  feature: "starterExport" | "githubIssues",
): Promise<void> {
  await assertFeature(db, await workspaceOfProject(db, project), feature);
}

/** Counts an AI request in a project against the plan of the project's workspace. */
export async function takeProjectAiRequest(db: Db, userId: string, project: { workspaceId?: string }): Promise<number> {
  return takeAiRequest(db, userId, await workspacePlan(db, await workspaceOfProject(db, project)));
}
