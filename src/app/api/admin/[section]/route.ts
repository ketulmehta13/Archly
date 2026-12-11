import { z } from "zod";
import { PLAN_IDS } from "@/core/plans";
import { route } from "@/server/api";
import { listAudit } from "@/server/admin/audit";
import { listUpgrades, listUsers, overview, requireAdmin, updateUser } from "@/server/admin/service";
import { adminSetPlan, decidePlanRequest, listPlans, updatePlan } from "@/server/billing/service";
import { HttpError, json, readJson } from "@/server/http";

/**
 * Admin API (admins only; everyone else gets a 404).
 *   GET   /api/admin/overview | users | plans | upgrades?status= | audit?action=&actor=
 *   PATCH /api/admin/users  { id, emailVerified?, isAdmin?, plan? }
 *   PATCH /api/admin/plans  { id, name?, tagline?, priceMonthly?, limits?, features?, active?, highlighted? }
 *   PATCH /api/admin/workspaces { id, plan }
 *   POST  /api/admin/upgrades { id, approve, note? }
 */

type Params = { section: string };
const UPGRADE_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;

export const GET = route<Params>(async (req, { section }) => {
  const { db } = await requireAdmin(req);
  const params = new URL(req.url).searchParams;
  switch (section) {
    case "overview":
      return json({ overview: await overview(db) });
    case "users":
      return json({ users: await listUsers(db) });
    case "plans":
      return json({ plans: await listPlans(db) });
    case "upgrades": {
      const status = z.enum(UPGRADE_STATUSES).optional().catch(undefined).parse(params.get("status") ?? undefined);
      return json({ upgrades: await listUpgrades(db, status) });
    }
    case "audit": {
      const action = params.get("action")?.slice(0, 60) || undefined;
      const actorId = params.get("actor")?.slice(0, 64) || undefined;
      return json({ entries: await listAudit(db, { action, actorId }) });
    }
    default:
      throw new HttpError(404, "Not found.");
  }
});

const userPatch = z.strictObject({
  id: z.string().min(1).max(64),
  emailVerified: z.boolean().optional(),
  isAdmin: z.boolean().optional(),
  plan: z.enum(PLAN_IDS).optional(),
});

const limit = z.number().int().min(0).max(1_000_000).nullable();
const planPatch = z.strictObject({
  id: z.enum(PLAN_IDS),
  name: z.string().trim().min(1).max(40).optional(),
  tagline: z.string().trim().max(120).optional(),
  priceMonthly: z.number().int().min(0).max(1_000_000).optional(),
  limits: z
    .strictObject({
      projects: limit,
      aiRequestsPerMonth: limit,
      members: limit,
      starterExport: z.boolean(),
      githubIssues: z.boolean(),
    })
    .optional(),
  features: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  active: z.boolean().optional(),
  highlighted: z.boolean().optional(),
});

const workspacePatch = z.strictObject({ id: z.string().min(1).max(64), plan: z.enum(PLAN_IDS) });

export const PATCH = route<Params>(async (req, { section }) => {
  const { admin, db } = await requireAdmin(req);
  switch (section) {
    case "users": {
      const { id, ...patch } = await readJson(req, userPatch, 2_000);
      await updateUser(db, admin, id, patch);
      return json({ users: await listUsers(db) });
    }
    case "plans": {
      const { id, ...patch } = await readJson(req, planPatch, 8_000);
      return json({ plan: await updatePlan(db, admin, id, patch) });
    }
    case "workspaces": {
      const { id, plan } = await readJson(req, workspacePatch, 1_000);
      await adminSetPlan(db, admin, id, plan);
      return json({ ok: true });
    }
    default:
      throw new HttpError(404, "Not found.");
  }
});

const decision = z.strictObject({
  id: z.string().min(1).max(64),
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

export const POST = route<Params>(async (req, { section }) => {
  const { admin, db } = await requireAdmin(req);
  if (section !== "upgrades") throw new HttpError(404, "Not found.");
  const { id, approve, note } = await readJson(req, decision, 2_000);
  return json({ upgrade: await decidePlanRequest(db, admin, id, approve, note) });
});
