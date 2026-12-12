import { beforeEach, describe, expect, it } from "vitest";
import { PAID_PLANS_ENABLED } from "@/core/plans";
import * as account from "@/app/api/account/route";
import * as adminRoute from "@/app/api/admin/[section]/route";
import * as register from "@/app/api/auth/register/route";
import * as login from "@/app/api/auth/login/route";
import * as verify from "@/app/api/auth/verify/route";
import * as billing from "@/app/api/billing/route";
import { changePassword, completeOnboarding } from "@/server/account/service";
import { updateUser } from "@/server/admin/service";
import { hashPassword, verifyPassword } from "@/server/auth";
import {
  cancelPlanRequest,
  decidePlanRequest,
  listPlans,
  requestPlanChange,
  takeAiRequest,
  updatePlan,
  workspacePlan,
} from "@/server/billing/service";
import { setDbForTests } from "@/server/db";
import type { Db, UserRecord } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { HttpError } from "@/server/http";
import { createProject } from "@/server/projects/service";
import { acceptInvite, inviteInfo, inviteMember, listMembers, transferOwnership } from "@/server/workspaces/members";
import { createWorkspace, ensurePersonalWorkspace, roleIn } from "@/server/workspaces/service";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

let ip = 0;
async function call(handler: unknown, method: string, opts: { body?: unknown; cookie?: string; url?: string; params?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.2.0.${ip++ % 250}`, host: "localhost" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  const req = new Request(opts.url ?? "http://localhost/api/x", {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve(opts.params ?? {}) });
  return { status: res.status, data: (await res.json()) as Json, headers: res.headers };
}
const cookieOf = (headers: Headers) => headers.get("set-cookie")!.split(";")[0]!;
const req = () => new Request("http://localhost/api/x", { headers: { host: "localhost" } });
const ENV = { NODE_ENV: "test" };

async function code(p: Promise<unknown>): Promise<{ status: number; code?: string }> {
  try {
    await p;
    return { status: 200 };
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, code: (e.details as { code?: string } | undefined)?.code };
    throw e;
  }
}

let db: Db;
const person = (id: string): UserRecord => ({ id, email: `${id}@example.com`, name: id, passwordHash: "x", createdAt: 1 });
const ana = person("ana");
const ben = person("ben");

beforeEach(async () => {
  db = await createMemoryDb();
  setDbForTests(db);
  for (const u of [ana, ben]) await db.users.insert({ ...u });
});

describe("plans and limits", () => {
  it("seeds the default plans and treats a workspace with no plan as Free", async () => {
    const plans = await listPlans(db);
    expect(plans.map((p) => p.id)).toEqual(["free", "pro", "team"]);
    const ws = await ensurePersonalWorkspace(db, ana);
    expect(ws.plan).toBeUndefined();
    expect((await workspacePlan(db, ws)).id).toBe("free");
  });

  it.runIf(PAID_PLANS_ENABLED)("stops a Free workspace at 3 projects with a plan_limit error, and lifts it on Pro", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    for (let i = 0; i < 3; i++) await createProject(db, ana, { name: `P${i}`, workspaceId: ws.id });
    expect(await code(createProject(db, ana, { name: "P4", workspaceId: ws.id }))).toEqual({ status: 402, code: "plan_limit" });
    await db.workspaces.update({ id: ws.id }, { plan: "pro" });
    expect(await code(createProject(db, ana, { name: "P4", workspaceId: ws.id }))).toEqual({ status: 200 });
  });

  it("counts AI requests per user per month and refuses past the limit", async () => {
    const plan = { ...(await listPlans(db))[0]!, limits: { ...(await listPlans(db))[0]!.limits, aiRequestsPerMonth: 2 } };
    const now = Date.UTC(2026, 4, 10);
    expect(await takeAiRequest(db, ana.id, plan, now)).toBe(1);
    expect(await takeAiRequest(db, ana.id, plan, now)).toBe(2);
    expect(await code(takeAiRequest(db, ana.id, plan, now))).toEqual({ status: 402, code: "plan_limit" });
    // Another user, and the next month, start from zero.
    expect(await takeAiRequest(db, ben.id, plan, now)).toBe(1);
    expect(await takeAiRequest(db, ana.id, plan, Date.UTC(2026, 5, 1))).toBe(1);
  });

  it.runIf(!PAID_PLANS_ENABLED)("with paid plans off, a Free workspace has no project, member or AI limit and every export", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    for (let i = 0; i < 5; i++) await createProject(db, ana, { name: `P${i}`, workspaceId: ws.id });
    expect(await db.projects.count({ workspaceId: ws.id })).toBe(5);
    const plan = await workspacePlan(db, ws);
    expect(plan.id).toBe("free");
    expect(plan.limits).toEqual({ projects: null, aiRequestsPerMonth: null, members: null, starterExport: true, githubIssues: true });
    expect(await code(requestPlanChange(db, ana, ws, "pro"))).toEqual({ status: 403 });
  });

  it("never lets the Free plan be hidden or priced", async () => {
    expect((await code(updatePlan(db, ana, "free", { active: false }))).status).toBe(400);
    expect((await code(updatePlan(db, ana, "free", { priceMonthly: 10 }))).status).toBe(400);
    const pro = await updatePlan(db, ana, "pro", { priceMonthly: 999 });
    expect(pro.priceMonthly).toBe(999);
    expect((await db.audit.find({ action: "plan.updated" })).length).toBe(1);
  });
});

describe("upgrade requests", () => {
  it.runIf(PAID_PLANS_ENABLED)("keeps one pending request per workspace until an admin approves it", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    const first = await requestPlanChange(db, ana, ws, "pro", "please");
    expect(first.applied).toBe(false);
    expect(first.request).toMatchObject({ plan: "pro", fromPlan: "free", status: "pending" });
    expect(first.checkout).toEqual({ mode: "manual" });
    expect((await code(requestPlanChange(db, ana, ws, "team"))).status).toBe(409);
    expect((await workspacePlan(db, (await db.workspaces.findOne({ id: ws.id }))!)).id).toBe("free");

    const decided = await decidePlanRequest(db, ben, first.request!.id, true, "paid");
    expect(decided.status).toBe("approved");
    expect((await db.workspaces.findOne({ id: ws.id }))!.plan).toBe("pro");
    expect((await code(decidePlanRequest(db, ben, first.request!.id, false))).status).toBe(409);
  });

  it.runIf(PAID_PLANS_ENABLED)("applies a move to Free at once and closes any pending request", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    await db.workspaces.update({ id: ws.id }, { plan: "team" });
    const pending = await requestPlanChange(db, ana, (await db.workspaces.findOne({ id: ws.id }))!, "pro");
    const down = await requestPlanChange(db, ana, (await db.workspaces.findOne({ id: ws.id }))!, "free");
    expect(down.applied).toBe(true);
    expect((await db.workspaces.findOne({ id: ws.id }))!.plan).toBe("free");
    expect((await db.upgrades.findOne({ id: pending.request!.id }))!.status).toBe("cancelled");
  });

  it.runIf(PAID_PLANS_ENABLED)("lets the owner cancel a pending request", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    const { request } = await requestPlanChange(db, ana, ws, "pro");
    await cancelPlanRequest(db, ana, ws, request!.id);
    expect((await db.upgrades.findOne({ id: request!.id }))!.status).toBe("cancelled");
    expect((await code(cancelPlanRequest(db, ana, ws, request!.id))).status).toBe(404);
  });
});

describe("members and invitations", () => {
  it.runIf(PAID_PLANS_ENABLED)("refuses an invite past the Free member limit", async () => {
    const team = await createWorkspace(db, ana, "Studio");
    expect(await code(inviteMember(db, ana, team.id, { email: "ben@example.com", role: "editor" }, req(), ENV))).toEqual({
      status: 402,
      code: "plan_limit",
    });
  });

  it("invites by email, shows the invite, and only lets that address accept it", async () => {
    const team = await createWorkspace(db, ana, "Studio");
    await db.workspaces.update({ id: team.id }, { plan: "pro" });
    const { invite, devUrl } = await inviteMember(db, ana, team.id, { email: "Ben@Example.com", role: "viewer" }, req(), ENV);
    expect(invite.email).toBe("ben@example.com");
    const secret = decodeURIComponent(devUrl!.split("/invite/")[1]!);
    expect(await inviteInfo(db, secret)).toMatchObject({ workspaceName: "Studio", status: "open", role: "viewer" });

    const carol = person("carol");
    await db.users.insert(carol);
    expect((await code(acceptInvite(db, carol, secret))).status).toBe(403);
    expect(await acceptInvite(db, ben, secret)).toEqual({ workspaceId: team.id });
    expect(await roleIn(db, ben.id, team.id)).toBe("viewer");
    expect((await inviteInfo(db, secret)).status).toBe("accepted");
    expect((await code(acceptInvite(db, ben, secret))).status).toBe(409);
    expect((await listMembers(db, ana, team.id)).members.map((m) => m.userId)).toEqual([ana.id, ben.id]);
  });

  it.runIf(PAID_PLANS_ENABLED)("counts open invites toward the member limit", async () => {
    const team = await createWorkspace(db, ana, "Studio");
    await db.workspaces.update({ id: team.id }, { plan: "pro" }); // 3 members
    await inviteMember(db, ana, team.id, { email: "x@example.com", role: "editor" }, req(), ENV);
    await inviteMember(db, ana, team.id, { email: "y@example.com", role: "editor" }, req(), ENV);
    expect((await code(inviteMember(db, ana, team.id, { email: "z@example.com", role: "editor" }, req(), ENV))).code).toBe("plan_limit");
    // Re-inviting the same address replaces the old invite instead of counting twice.
    expect((await code(inviteMember(db, ana, team.id, { email: "x@example.com", role: "viewer" }, req(), ENV))).status).toBe(200);
  });

  it("hands a team workspace to another member, never a personal one", async () => {
    const personal = await ensurePersonalWorkspace(db, ana);
    expect((await code(transferOwnership(db, ana, personal.id, ben.id))).status).toBe(400);
    const team = await createWorkspace(db, ana, "Studio");
    await db.members.insert({ id: "mem_b", workspaceId: team.id, userId: ben.id, role: "editor", createdAt: 1 });
    await transferOwnership(db, ana, team.id, ben.id);
    expect(await roleIn(db, ben.id, team.id)).toBe("owner");
    expect(await roleIn(db, ana.id, team.id)).toBe("editor");
    expect((await db.workspaces.findOne({ id: team.id }))!.ownerId).toBe(ben.id);
  });
});

describe("customer journey", () => {
  it("signs up unverified with onboarding pending, verifies by link, and can sign in either way", async () => {
    const r = await call(register.POST, "POST", { body: { email: "new@example.com", password: "a good password", name: "New", plan: "pro" } });
    expect(r.status).toBe(201);
    expect(r.data.devVerifyUrl).toMatch(/\/verify-email\?token=/);
    const stored = (await db.users.findOne({ email: "new@example.com" }))!;
    expect(stored).toMatchObject({ emailVerified: false, onboardingPending: true, onboarding: { plan: "pro" } });

    const signedIn = await call(login.POST, "POST", { body: { email: "new@example.com", password: "a good password" } });
    expect(signedIn.status).toBe(200);

    const token = new URL(r.data.devVerifyUrl as string).searchParams.get("token")!;
    expect((await call(verify.POST, "POST", { body: { token } })).status).toBe(200);
    expect((await db.users.findOne({ id: stored.id }))!.emailVerified).toBe(true);
    expect((await call(verify.POST, "POST", { body: { token } })).status).toBe(400);

    const me = await call(account.GET, "GET", { cookie: cookieOf(signedIn.headers) });
    expect(me.data.account).toMatchObject({ emailVerified: true, onboardingPending: true, plan: { id: "free" } });
    const done = await call(account.POST, "POST", { cookie: cookieOf(signedIn.headers), body: { action: "onboarding", role: "founder" } });
    expect(done.data.account.onboardingPending).toBe(false);
    expect((await db.users.findOne({ id: stored.id }))!.onboarding).toEqual({ role: "founder", plan: "pro" });
  });

  it("changes the password only with the current one", async () => {
    const user = { ...ana, passwordHash: await hashPassword("old password 1") };
    await db.users.update({ id: ana.id }, { passwordHash: user.passwordHash });
    expect((await code(changePassword(db, user, "wrong", "new password 2"))).status).toBe(400);
    await changePassword(db, user, "old password 1", "new password 2");
    expect(await verifyPassword("new password 2", (await db.users.findOne({ id: ana.id }))!.passwordHash)).toBe(true);
  });

  it("clears onboarding and keeps only the answers given", async () => {
    await db.users.update({ id: ana.id }, { onboardingPending: true });
    const done = await completeOnboarding(db, (await db.users.findOne({ id: ana.id }))!, { goal: "learning", role: undefined });
    expect(done.onboardingPending).toBe(false);
    expect(done.onboarding).toEqual({ goal: "learning" });
  });

  it("reports the current workspace's plan and usage", async () => {
    const r = await call(register.POST, "POST", { body: { email: "u@example.com", password: "a good password" } });
    const b = await call(billing.GET, "GET", { cookie: cookieOf(r.headers) });
    expect(b.status).toBe(200);
    expect(b.data.plan.id).toBe("free");
    expect(b.data.usage).toMatchObject({ projects: 0, members: 1, openInvites: 0, aiRequests: 0 });
    expect(b.data.pending).toBeNull();
    expect(b.data.payments).toEqual({ provider: "razorpay", configured: false });
  });
});

describe("admin", () => {
  it("hides the admin API from everyone but admins", async () => {
    const r = await call(register.POST, "POST", { body: { email: "boss@example.com", password: "a good password" } });
    const cookie = cookieOf(r.headers);
    expect((await call(adminRoute.GET, "GET", { cookie, params: { section: "overview" } })).status).toBe(404);
    await db.users.update({ email: "boss@example.com" }, { role: "admin" });
    const ok = await call(adminRoute.GET, "GET", { cookie, params: { section: "overview" } });
    expect(ok.status).toBe(200);
    expect(ok.data.overview.users.total).toBe(3);
    expect(ok.data.overview.signups).toHaveLength(14);
    expect((await call(adminRoute.GET, "GET", { cookie, params: { section: "nope" } })).status).toBe(404);
  });

  it("updates users, but never removes the acting admin's own access", async () => {
    const admin = { ...ana, role: "admin" as const };
    await db.users.update({ id: ana.id }, { role: "admin" });
    expect((await code(updateUser(db, admin, ana.id, { isAdmin: false }))).status).toBe(400);
    // Ben has never opened Projects: setting his plan creates his personal workspace.
    await updateUser(db, admin, ben.id, { emailVerified: true, isAdmin: true, plan: "team" });
    const saved = (await db.users.findOne({ id: ben.id }))!;
    expect(saved).toMatchObject({ emailVerified: true, role: "admin" });
    const ws = (await db.workspaces.find({ ownerId: ben.id, personal: true }))[0]!;
    expect(ws.plan).toBe("team");
    expect((await db.audit.find({ actorId: ana.id })).length).toBeGreaterThanOrEqual(2);
  });
});
