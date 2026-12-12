import { z } from "zod";
import { PLAN_IDS } from "@/core/plans";
import { route } from "@/server/api";
import { listAudit } from "@/server/admin/audit";
import { listShares, listUpgrades, listUsers, overview, requireAdmin, revokeShare, updateUser } from "@/server/admin/service";
import { getSettings, listAiLogs, systemInfo, updateSettings } from "@/server/admin/settings";
import type { SettingsPatch } from "@/server/admin/settings";
import { describeStore } from "@/server/db";
import { listTickets, replyAsAdmin, setTicketStatus } from "@/server/support/tickets";
import { MODULE_IDS } from "@/core/modules/common";
import { FLAG_IDS, MAX_FAQ_ITEMS, MAX_PROMPT_CHARS } from "@/core/site";
import { EMAIL_KINDS } from "@/core/emails";
import {
  adminSetPlan,
  adminSetWorkspaceLimits,
  adminSetWorkspaceStatus,
  decidePlanRequest,
  listPlans,
  updatePlan,
} from "@/server/billing/service";
import { listWorkspaces, workspaceDetail } from "@/server/admin/workspaces";
import { HttpError, json, readJson } from "@/server/http";

/**
 * Admin API (admins only; everyone else gets a 404).
 *   GET   /api/admin/overview | users | plans | upgrades?status= | audit?action=&actor=
 *         | settings | ai | support?status= | shares | system
 *   PATCH /api/admin/users  { id, emailVerified?, isAdmin?, plan?, status? }
 *   PATCH /api/admin/settings { flags?, prompts?, hiddenTemplates?, hiddenPresets?, banner?, landing? }
 *   PATCH /api/admin/support { id, status }
 *   POST  /api/admin/support { id, body }: reply
 *   POST  /api/admin/shares { id }: withdraw a public link
 *   PATCH /api/admin/plans  { id, name?, tagline?, priceMonthly?, limits?, features?, active?, highlighted? }
 *   GET   /api/admin/workspaces[?id=]: the list, or one workspace with members, projects and limits
 *   PATCH /api/admin/workspaces { id, plan?, status?, reason?, limits? (null resets) }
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
    case "workspaces": {
      const id = params.get("id")?.slice(0, 64);
      return json(id ? { detail: await workspaceDetail(db, id) } : { workspaces: await listWorkspaces(db) });
    }
    case "upgrades": {
      const status = z.enum(UPGRADE_STATUSES).optional().catch(undefined).parse(params.get("status") ?? undefined);
      return json({ upgrades: await listUpgrades(db, status) });
    }
    case "audit": {
      const action = params.get("action")?.slice(0, 60) || undefined;
      const actorId = params.get("actor")?.slice(0, 64) || undefined;
      return json({ entries: await listAudit(db, { action, actorId }) });
    }
    case "settings":
      return json({ settings: await getSettings(db, 0) });
    case "ai":
      return json(await listAiLogs(db));
    case "support": {
      const status = z.enum(TICKET_STATUSES).optional().catch(undefined).parse(params.get("status") ?? undefined);
      return json({ tickets: await listTickets(db, status) });
    }
    case "shares":
      return json({ shares: await listShares(db) });
    case "system":
      return json({ system: await systemInfo(db, describeStore()) });
    default:
      throw new HttpError(404, "Not found.");
  }
});

const userPatch = z.strictObject({
  id: z.string().min(1).max(64),
  emailVerified: z.boolean().optional(),
  isAdmin: z.boolean().optional(),
  plan: z.enum(PLAN_IDS).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});

const TICKET_STATUSES = ["open", "answered", "closed"] as const;
const settingsPatch = z.strictObject({
  flags: z.partialRecord(z.enum(FLAG_IDS), z.boolean()).optional(),
  prompts: z.partialRecord(z.enum(MODULE_IDS), z.string().max(MAX_PROMPT_CHARS)).optional(),
  hiddenTemplates: z.array(z.string().max(40)).max(50).optional(),
  hiddenPresets: z.array(z.string().max(40)).max(50).optional(),
  banner: z
    .strictObject({
      text: z.string().trim().max(200),
      href: z.string().trim().max(300),
      tone: z.enum(["info", "warning"]),
      active: z.boolean(),
    })
    .optional(),
  landing: z.strictObject({ headline: z.string().trim().max(120), subheadline: z.string().trim().max(300) }).optional(),
  faq: z
    .array(z.strictObject({ q: z.string().trim().min(1).max(200), a: z.string().trim().min(1).max(1500) }))
    .max(MAX_FAQ_ITEMS)
    .optional(),
  ai: z
    .strictObject({
      dailyPerPlan: z.partialRecord(z.enum(PLAN_IDS), z.number().int().min(0).max(1_000_000).nullable()).optional(),
      globalDailyCap: z.number().int().min(0).max(10_000_000).nullable().optional(),
    })
    .optional(),
  emails: z
    .partialRecord(
      z.enum(EMAIL_KINDS),
      z.strictObject({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(5000) }).nullable(),
    )
    .optional(),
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

const workspacePatch = z.strictObject({
  id: z.string().min(1).max(64),
  plan: z.enum(PLAN_IDS).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  reason: z.string().trim().max(300).optional(),
  /** null resets to the plan's limits. */
  limits: z
    .strictObject({
      projects: limit.optional(),
      aiRequestsPerMonth: limit.optional(),
      members: limit.optional(),
      starterExport: z.boolean().optional(),
      githubIssues: z.boolean().optional(),
    })
    .nullable()
    .optional(),
});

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
      const { id, plan, status, reason, limits } = await readJson(req, workspacePatch, 2_000);
      if (plan) await adminSetPlan(db, admin, id, plan);
      if (status) await adminSetWorkspaceStatus(db, admin, id, status, reason);
      if (limits !== undefined) await adminSetWorkspaceLimits(db, admin, id, limits);
      return json({ ok: true, detail: await workspaceDetail(db, id) });
    }
    case "settings": {
      const patch = await readJson(req, settingsPatch, 40_000);
      return json({ settings: await updateSettings(db, admin, patch as SettingsPatch) });
    }
    case "support": {
      const { id, status } = await readJson(
        req,
        z.strictObject({ id: z.string().min(1).max(64), status: z.enum(TICKET_STATUSES) }),
        1_000,
      );
      return json({ ticket: await setTicketStatus(db, admin, id, status) });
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
  switch (section) {
    case "upgrades": {
      const { id, approve, note } = await readJson(req, decision, 2_000);
      return json({ upgrade: await decidePlanRequest(db, admin, id, approve, note) });
    }
    case "support": {
      const { id, body } = await readJson(
        req,
        z.strictObject({ id: z.string().min(1).max(64), body: z.string().trim().min(1).max(5000) }),
        12_000,
      );
      return json({ ticket: await replyAsAdmin(db, admin, id, body, req) });
    }
    case "shares": {
      const { id } = await readJson(req, z.strictObject({ id: z.string().min(1).max(64) }), 1_000);
      await revokeShare(db, admin, id);
      return json({ ok: true });
    }
    default:
      throw new HttpError(404, "Not found.");
  }
});
