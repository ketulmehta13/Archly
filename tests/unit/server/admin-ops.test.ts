import { beforeEach, describe, expect, it } from "vitest";
import * as adminRoute from "@/app/api/admin/[section]/route";
import { POST as anonymousDraft } from "@/app/api/ai/draft/route";
import * as login from "@/app/api/auth/login/route";
import * as register from "@/app/api/auth/register/route";
import * as site from "@/app/api/site/route";
import * as support from "@/app/api/support/route";
import { emptySchema } from "@/core/schema/types";
import { DEFAULT_SETTINGS, toPublicSite } from "@/core/site";
import { listShares, revokeShare, updateUser } from "@/server/admin/service";
import { assertFlag, getSettings, listAiLogs, promptFor, updateSettings, withAiLog } from "@/server/admin/settings";
import { buildSystemPrompt } from "@/server/ai/prompt";
import type { AiProvider, CompletionRequest } from "@/server/ai/types";
import { hashPassword, sessionUser } from "@/server/auth";
import { setDbForTests } from "@/server/db";
import type { Db, UserRecord } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { HttpError } from "@/server/http";
import {
  closeMyTicket,
  createTicket,
  listMyTickets,
  listTickets,
  MAX_OPEN_TICKETS,
  replyAsAdmin,
  replyAsUser,
  setTicketStatus,
} from "@/server/support/tickets";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

let ip = 0;
async function call(handler: unknown, method: string, opts: { body?: unknown; cookie?: string; params?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.3.0.${ip++ % 250}`, host: "localhost" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  const req = new Request("http://localhost/api/x", {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve(opts.params ?? {}) });
  return { status: res.status, data: (await res.json()) as Json, headers: res.headers };
}
const cookieOf = (headers: Headers) => headers.get("set-cookie")!.split(";")[0]!;
const req = () => new Request("http://localhost/api/x", { headers: { host: "localhost" } });
const NO_EMAIL = { NODE_ENV: "test" };

async function status(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
}

let db: Db;
const person = (id: string, extra: Partial<UserRecord> = {}): UserRecord => ({
  id,
  email: `${id}@example.com`,
  name: id,
  passwordHash: "x",
  createdAt: 1,
  ...extra,
});
const admin = person("root", { role: "admin" });
const ana = person("ana");

beforeEach(async () => {
  db = await createMemoryDb();
  setDbForTests(db);
  for (const u of [admin, ana]) await db.users.insert({ ...u });
});

async function signIn(email: string, password = "a good password") {
  return call(login.POST, "POST", { body: { email, password } });
}

describe("site settings and feature switches", () => {
  it("starts from the defaults (everything on) and exposes only public fields", async () => {
    const s = await getSettings(db);
    expect(s.flags).toEqual(DEFAULT_SETTINGS.flags);
    expect(Object.values(s.flags).every(Boolean)).toBe(true);
    const r = await call(site.GET, "GET");
    expect(r.status).toBe(200);
    expect(r.data.site.banner).toBeNull();
    expect(r.data.site).not.toHaveProperty("prompts");
  });

  it("saves a patch, merges flags, validates input and writes an audit entry", async () => {
    const s = await updateSettings(db, admin, { flags: { github: false } });
    expect(s.flags.github).toBe(false);
    expect(s.flags.ai).toBe(true);
    // A second patch keeps the first.
    const again = await updateSettings(db, admin, { hiddenTemplates: ["blog"] });
    expect(again.flags.github).toBe(false);
    expect(again.hiddenTemplates).toEqual(["blog"]);
    expect(await status(updateSettings(db, admin, { prompts: { nope: "x" } }))).toBe(400);
    expect(await status(updateSettings(db, admin, { prompts: { database: "x".repeat(4001) } }))).toBe(400);
    const badLink = { text: "Hi", href: "javascript:alert(1)", tone: "info" as const, active: true };
    expect(await status(updateSettings(db, admin, { banner: badLink }))).toBe(400);
    expect(await status(updateSettings(db, admin, { banner: { ...badLink, href: "//evil.example" } }))).toBe(400);
    const audit = await db.audit.find({ action: "settings.updated" });
    expect(audit).toHaveLength(2);
  });

  it("shows an active banner to visitors, and hides an inactive or empty one", async () => {
    await updateSettings(db, admin, { banner: { text: "Maintenance tonight", href: "/status", tone: "warning", active: true } });
    expect(toPublicSite(await getSettings(db)).banner).toMatchObject({ text: "Maintenance tonight", tone: "warning" });
    await updateSettings(db, admin, { banner: { text: "  ", href: "", tone: "info", active: true } });
    expect(toPublicSite(await getSettings(db)).banner).toBeNull();
  });

  it("refuses a switched-off feature with a feature_off error", async () => {
    await updateSettings(db, admin, { flags: { invites: false } });
    try {
      await assertFlag(db, "invites");
      throw new Error("expected a refusal");
    } catch (e) {
      expect(e).toBeInstanceOf(HttpError);
      expect((e as HttpError).status).toBe(403);
      expect((e as HttpError).details).toMatchObject({ code: "feature_off", flag: "invites" });
    }
    await expect(assertFlag(db, "github")).resolves.toBeUndefined();
  });

  it("pauses sign-ups at the register route", async () => {
    await updateSettings(db, admin, { flags: { signups: false } });
    const r = await call(register.POST, "POST", { body: { email: "new@example.com", password: "a good password" } });
    expect(r.status).toBe(403);
    expect(await db.users.findOne({ email: "new@example.com" })).toBeNull();
    await updateSettings(db, admin, { flags: { signups: true } });
    const ok = await call(register.POST, "POST", { body: { email: "new@example.com", password: "a good password" } });
    expect(ok.status).toBe(201);
  });

  it("turns off scratch-editor AI for anonymous visitors", async () => {
    await updateSettings(db, admin, { flags: { demoAi: false } });
    const res = await anonymousDraft(
      new Request("http://localhost/api/ai/draft", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost", "x-forwarded-for": "10.9.9.9" },
        body: JSON.stringify({ schema: emptySchema("postgres"), message: "create a users table with email" }),
      }),
    );
    expect(res.status).toBe(503);
    expect(((await res.json()) as Json).details).toMatchObject({ code: "feature_off" });
  });
});

describe("prompt manager", () => {
  it("adds an admin's module instructions to the system prompt", async () => {
    expect(await promptFor(db, "database")).toBeUndefined();
    await updateSettings(db, admin, { prompts: { database: "Always add created_at and updated_at." } });
    const extra = await promptFor(db, "database");
    expect(extra).toBe("Always add created_at and updated_at.");
    const prompt = buildSystemPrompt("postgres", extra);
    expect(prompt).toContain("Always add created_at and updated_at.");
    expect(prompt.startsWith(buildSystemPrompt("postgres"))).toBe(true);
    // An empty text removes the instructions again.
    await updateSettings(db, admin, { prompts: { database: "   " } });
    expect(await promptFor(db, "database")).toBeUndefined();
  });
});

describe("AI log", () => {
  const request = (task?: "ask"): CompletionRequest => ({
    system: "s",
    messages: [{ role: "user", content: "hi" }],
    outputSchema: {},
    context: { schema: emptySchema("postgres"), request: "hi", attempt: 1, task },
  });
  const flush = () => new Promise((r) => setTimeout(r, 5));

  it("writes one row per completion with tokens, latency and kind, and failures too", async () => {
    const ok: AiProvider = {
      name: "mock",
      model: "mock-1",
      async complete(r) {
        r.onUsage?.({ inputTokens: 120, outputTokens: 30 });
        return "{}";
      },
    };
    const failing: AiProvider = {
      name: "mock",
      model: "mock-1",
      async complete() {
        throw new Error("provider down");
      },
    };
    await withAiLog(ok, db, { userId: ana.id, projectId: "p1", kind: "draft" }).complete(request());
    await withAiLog(ok, db, { userId: ana.id, kind: "draft" }).complete(request("ask"));
    await withAiLog(ok, db, { userId: null, kind: "demo" }).complete(request());
    await expect(withAiLog(failing, db, { userId: ana.id, kind: "draft" }).complete(request())).rejects.toThrow("provider down");
    await flush();

    const { logs, stats } = await listAiLogs(db);
    expect(logs).toHaveLength(4);
    expect(logs.map((l) => l.kind).sort()).toEqual(["ask", "demo", "draft", "draft"]);
    const first = logs.find((l) => l.projectId === "p1")!;
    expect(first).toMatchObject({ ok: true, inputTokens: 120, outputTokens: 30, userEmail: "ana@example.com" });
    expect(logs.find((l) => !l.ok)?.error).toBe("provider down");
    expect(stats.last24h.requests).toBe(4);
  });
});

describe("suspension", () => {
  it("blocks sign-in and ends existing sessions; reactivating restores access", async () => {
    await db.users.insert({ ...person("sam"), passwordHash: await hashPassword("a good password") });
    const before = await signIn("sam@example.com");
    expect(before.status).toBe(200);
    const cookie = cookieOf(before.headers);

    expect(await status(updateUser(db, admin, admin.id, { status: "suspended" }))).toBe(400);
    await updateUser(db, admin, "sam", { status: "suspended" });

    expect((await signIn("sam@example.com")).status).toBe(403);
    const withCookie = () => new Request("http://localhost/api/x", { headers: { host: "localhost", cookie } });
    expect(await sessionUser(withCookie())).toBeNull();

    await updateUser(db, admin, "sam", { status: "active" });
    expect((await signIn("sam@example.com")).status).toBe(200);
    expect((await sessionUser(withCookie()))?.id).toBe("sam");
  });
});

describe("support tickets", () => {
  it("runs the full conversation: open, admin reply, customer reply reopens, close", async () => {
    const t = await createTicket(db, ana, { subject: "Export fails", category: "bug", body: "The zip is empty." }, NO_EMAIL);
    expect(t.status).toBe("open");
    expect((await listMyTickets(db, ana)).map((x) => x.id)).toEqual([t.id]);

    const answered = await replyAsAdmin(db, admin, t.id, "Fixed, please retry.", req(), NO_EMAIL);
    expect(answered.status).toBe("answered");
    expect(answered.messages.map((m) => m.from)).toEqual(["user", "admin"]);

    const reopened = await replyAsUser(db, ana, t.id, "Works now, thanks!");
    expect(reopened.status).toBe("open");
    expect(reopened.messages).toHaveLength(3);

    expect((await closeMyTicket(db, ana, t.id)).status).toBe("closed");
    expect((await listTickets(db, "closed")).map((x) => x.id)).toEqual([t.id]);
    expect((await setTicketStatus(db, admin, t.id, "open")).status).toBe("open");
    expect((await db.audit.find({})).map((a) => a.action)).toEqual(
      expect.arrayContaining(["support.opened", "support.replied", "support.status"]),
    );
  });

  it("keeps tickets private to their owner and limits open requests", async () => {
    const other = person("ozzy");
    const t = await createTicket(db, ana, { subject: "Hi", category: "question", body: "?" }, NO_EMAIL);
    expect(await status(replyAsUser(db, other, t.id, "sneaky"))).toBe(404);
    expect(await status(closeMyTicket(db, other, t.id))).toBe(404);
    for (let i = 1; i < MAX_OPEN_TICKETS; i++)
      await createTicket(db, ana, { subject: `Q${i}`, category: "question", body: "?" }, NO_EMAIL);
    expect(await status(createTicket(db, ana, { subject: "One more", category: "question", body: "?" }, NO_EMAIL))).toBe(429);
    expect(await status(createTicket(db, ana, { subject: " ", category: "question", body: "?" }, NO_EMAIL))).toBe(400);
  });

  it("serves the customer and admin routes", async () => {
    await db.users.insert({ ...person("cy"), passwordHash: await hashPassword("a good password") });
    const cookie = cookieOf((await signIn("cy@example.com")).headers);
    const opened = await call(support.POST, "POST", { cookie, body: { subject: "Billing", category: "billing", body: "Invoice?" } });
    expect(opened.status).toBe(201);
    const id = opened.data.ticket.id as string;
    expect((await call(support.GET, "GET", { cookie })).data.tickets).toHaveLength(1);
    expect((await call(support.PATCH, "PATCH", { cookie, body: { id, body: "Any news?" } })).status).toBe(200);
    expect((await call(support.GET, "GET")).status).toBe(401);

    // Not an admin yet: the admin section is hidden.
    expect((await call(adminRoute.GET, "GET", { cookie, params: { section: "support" } })).status).toBe(404);
    await db.users.update({ id: "cy" }, { role: "admin" });
    const list = await call(adminRoute.GET, "GET", { cookie, params: { section: "support" } });
    expect(list.data.tickets.map((t: Json) => t.id)).toEqual([id]);
    const reply = await call(adminRoute.POST, "POST", { cookie, params: { section: "support" }, body: { id, body: "Sent." } });
    expect(reply.data.ticket.status).toBe("answered");
    const closed = await call(adminRoute.PATCH, "PATCH", { cookie, params: { section: "support" }, body: { id, status: "closed" } });
    expect(closed.data.ticket.status).toBe("closed");
  });
});

describe("moderation and system", () => {
  it("lists live share links and lets an admin revoke one", async () => {
    await db.projects.insert({
      id: "p1",
      ownerId: ana.id,
      name: "Shop",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    await db.shares.insert({ id: "s1", projectId: "p1", token: "t1", role: "view", createdBy: ana.id, createdAt: 2, revokedAt: null });
    await db.shares.insert({ id: "s2", projectId: "p1", token: "t2", role: "view", createdBy: ana.id, createdAt: 1, revokedAt: 5 });
    const rows = await listShares(db);
    expect(rows).toEqual([expect.objectContaining({ id: "s1", projectName: "Shop", ownerEmail: "ana@example.com" })]);
    await revokeShare(db, admin, "s1");
    expect(await listShares(db)).toEqual([]);
    expect(await status(revokeShare(db, admin, "s1"))).toBe(404);
    expect(await db.audit.findOne({ action: "moderation.share_revoked" })).not.toBeNull();
  });

  it("serves settings and system sections to admins only", async () => {
    await db.users.insert({ ...person("dee"), passwordHash: await hashPassword("a good password"), role: "admin" });
    const cookie = cookieOf((await signIn("dee@example.com")).headers);
    const settings = await call(adminRoute.GET, "GET", { cookie, params: { section: "settings" } });
    expect(settings.data.settings.flags.ai).toBe(true);
    const saved = await call(adminRoute.PATCH, "PATCH", {
      cookie,
      params: { section: "settings" },
      body: { flags: { ai: false }, landing: { headline: "Plan apps faster", subheadline: "" } },
    });
    expect(saved.status).toBe(200);
    expect(saved.data.settings.flags.ai).toBe(false);
    expect((await getSettings(db, 0)).landing.headline).toBe("Plan apps faster");
    const sys = await call(adminRoute.GET, "GET", { cookie, params: { section: "system" } });
    expect(sys.status).toBe(200);
    expect(sys.data.system).toBeTruthy();
    expect(JSON.stringify(sys.data.system)).not.toMatch(/mongodb(\+srv)?:\/\//);
    const ai = await call(adminRoute.GET, "GET", { cookie, params: { section: "ai" } });
    expect(ai.data.stats).toBeTruthy();
  });
});
