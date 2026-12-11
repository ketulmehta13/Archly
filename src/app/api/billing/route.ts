import { z } from "zod";
import { authed, route } from "@/server/api";
import { paymentProvider } from "@/server/billing/payments";
import {
  aiUsage,
  cancelPlanRequest,
  listPlans,
  monthKey,
  requestPlanChange,
  toUpgradeDTO,
  workspacePlan,
} from "@/server/billing/service";
import { enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";
import { requestWorkspace } from "@/server/workspaces/current";
import { projectAccess, requireWorkspace } from "@/server/workspaces/service";
import type { Db } from "@/server/db/types";

async function workspaceOfProject(db: Db, userId: string, projectId: string) {
  const { project, role } = await projectAccess(db, userId, projectId.slice(0, 64), "view");
  const workspace = project.workspaceId ? await db.workspaces.findOne({ id: project.workspaceId }) : null;
  if (!workspace) throw new HttpError(404, "Project not found.");
  return { workspace, role };
}

/**
 * Plan and usage of the current workspace (the workspace cookie).
 *   GET    → { plans, workspace, plan, usage, pending, history, payments }
 *            ?project=<id>: of that project's workspace instead (any member may read it)
 *   POST   → { plan, note? }: ask to change plan (owner only; Free applies at once)
 *   DELETE → ?request=<id>: cancel a pending request (owner only)
 */

export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  const projectId = new URL(req.url).searchParams.get("project");
  const { workspace, role } = projectId ? await workspaceOfProject(db, user.id, projectId) : await requestWorkspace(req, db, user);
  const [plans, plan, projects, members, invites, requests, ai] = await Promise.all([
    listPlans(db),
    workspacePlan(db, workspace),
    db.projects.count({ workspaceId: workspace.id }),
    db.members.count({ workspaceId: workspace.id }),
    db.invites.find({ workspaceId: workspace.id }),
    db.upgrades.find({ workspaceId: workspace.id }, { sort: { field: "createdAt", dir: -1 }, limit: 20 }),
    aiUsage(db, user.id),
  ]);
  const now = Date.now();
  const provider = paymentProvider();
  const pending = requests.find((r) => r.status === "pending");
  return json({
    plans: plans.filter((p) => p.active || p.id === plan.id),
    workspace: {
      id: workspace.id,
      name: workspace.name,
      personal: Boolean(workspace.personal),
      role,
      planSince: workspace.planSince ?? null,
    },
    plan,
    usage: {
      month: monthKey(now),
      projects,
      members,
      openInvites: invites.filter((i) => !i.acceptedAt && i.expiresAt > now).length,
      aiRequests: ai,
    },
    pending: pending ? toUpgradeDTO(pending) : null,
    history: requests.map(toUpgradeDTO),
    payments: { provider: provider.name, configured: provider.configured },
  });
});

const limiter = createRateLimiter({ limit: 5, windowMs: 60_000 });
const postSchema = z.strictObject({
  plan: z.string().trim().min(1).max(20),
  note: z.string().trim().max(500).optional(),
});

/** The owner of the current workspace, or a 403. */
async function ownedWorkspace(req: Request) {
  const { user, db } = await authed(req);
  const current = await requestWorkspace(req, db, user);
  const { workspace } = await requireWorkspace(db, user.id, current.workspace.id, "manage");
  return { user, db, workspace };
}

export const POST = route(async (req) => {
  const { user, db, workspace } = await ownedWorkspace(req);
  enforceRateLimit(limiter, user.id, "plan requests");
  const body = await readJson(req, postSchema, 2_000);
  return json(await requestPlanChange(db, user, workspace, body.plan, body.note), { status: 201 });
});

export const DELETE = route(async (req) => {
  const id = new URL(req.url).searchParams.get("request");
  if (!id) throw new HttpError(400, "Which request?");
  const { user, db, workspace } = await ownedWorkspace(req);
  await cancelPlanRequest(db, user, workspace, id);
  return json({ ok: true });
});
