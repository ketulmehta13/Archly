import { beforeEach, describe, expect, it } from "vitest";
import * as deleteRoute from "@/app/api/account/delete/route";
import * as exportRoute from "@/app/api/account/export/route";
import * as sessionsRoute from "@/app/api/account/sessions/route";
import * as login from "@/app/api/auth/login/route";
import * as logout from "@/app/api/auth/logout/route";
import { deleteAccount, exportAccount } from "@/server/account/data";
import { authSecret, createSessionToken, hashPassword, sessionUser } from "@/server/auth";
import { describeDevice, maskIp } from "@/server/auth/sessions";
import { setDbForTests } from "@/server/db";
import type { Db, UserRecord } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { HttpError } from "@/server/http";
import { createProject } from "@/server/projects/service";
import { ensurePersonalWorkspace } from "@/server/workspaces/service";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

let ip = 0;
async function call(handler: unknown, method: string, opts: { body?: unknown; cookie?: string; url?: string; ua?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.7.0.${ip++ % 250}`, host: "localhost" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.ua) headers["user-agent"] = opts.ua;
  const req = new Request(opts.url ?? "http://localhost/api/x", {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve({}) });
  const text = await res.text();
  return { status: res.status, data: (text.startsWith("{") ? JSON.parse(text) : {}) as Json, headers: res.headers, text };
}
const cookieOf = (headers: Headers) => headers.get("set-cookie")!.split(";")[0]!;
const asReq = (cookie: string) => new Request("http://localhost/api/x", { headers: { cookie, host: "localhost" } });

let db: Db;
let ana: UserRecord;
const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const SAFARI_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

beforeEach(async () => {
  db = await createMemoryDb();
  setDbForTests(db);
  ana = { id: "ana", email: "ana@example.com", name: "Ana", passwordHash: await hashPassword("a good password"), createdAt: 1 };
  await db.users.insert({ ...ana });
});

const signIn = async (ua = CHROME_WIN) =>
  cookieOf((await call(login.POST, "POST", { body: { email: ana.email, password: "a good password" }, ua })).headers);

describe("sessions", () => {
  it("records each sign-in and lists them with the current browser marked", async () => {
    const a = await signIn(CHROME_WIN);
    await signIn(SAFARI_IOS);
    const r = await call(sessionsRoute.GET, "GET", { cookie: a });
    expect(r.status).toBe(200);
    expect(r.data.sessions).toHaveLength(2);
    const current = r.data.sessions.find((s: Json) => s.current);
    expect(current.device).toBe("Chrome on Windows");
    expect(r.data.sessions.map((s: Json) => s.device)).toContain("Safari on iOS");
    expect(current.ip).toMatch(/^10\.7\.0\.x$/);
  });

  it("signs out one device, and refuses to end this browser from the list", async () => {
    const a = await signIn();
    const b = await signIn(SAFARI_IOS);
    const list = (await call(sessionsRoute.GET, "GET", { cookie: a })).data.sessions as Json[];
    const other = list.find((s) => !s.current)!;
    const mine = list.find((s) => s.current)!;
    expect((await call(sessionsRoute.DELETE, "DELETE", { cookie: a, url: `http://localhost/x?id=${other.id}` })).status).toBe(200);
    expect(await sessionUser(asReq(b))).toBeNull();
    expect((await sessionUser(asReq(a)))?.id).toBe("ana");
    expect((await call(sessionsRoute.DELETE, "DELETE", { cookie: a, url: `http://localhost/x?id=${mine.id}` })).status).toBe(400);
  });

  it("logs out other devices, including an older cookie with no stored session", async () => {
    const legacy = `archly_session=${createSessionToken("ana", authSecret(), Date.now() - 60_000)}`;
    expect((await sessionUser(asReq(legacy)))?.id).toBe("ana");
    const a = await signIn();
    const b = await signIn(SAFARI_IOS);
    const r = await call(sessionsRoute.DELETE, "DELETE", { cookie: a, url: "http://localhost/x?others=1" });
    expect(r.data.ended).toBe(1);
    expect(await sessionUser(asReq(b))).toBeNull();
    expect(await sessionUser(asReq(legacy))).toBeNull();
    expect((await sessionUser(asReq(a)))?.id).toBe("ana");
  });

  it("ends the stored session on sign-out", async () => {
    const a = await signIn();
    await call(logout.POST, "POST", { cookie: a });
    expect(await sessionUser(asReq(a))).toBeNull();
  });

  it("describes devices and masks addresses", () => {
    expect(describeDevice("")).toBe("Unknown device");
    expect(describeDevice("Mozilla/5.0 (Macintosh) Gecko/20100101 Firefox/133.0")).toBe("Firefox on macOS");
    expect(maskIp("203.0.113.42")).toBe("203.0.113.x");
    expect(maskIp("unknown")).toBe("");
    expect(maskIp("::1")).toBe("");
    expect(maskIp("::ffff:198.51.100.7")).toBe("198.51.100.x");
    expect(maskIp("2001:db8:85a3::8a2e:370:7334")).toBe("2001:db8:85a3:…");
  });
});

describe("export and delete account", () => {
  it("exports everything without secrets", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    await createProject(db, ana, { name: "Shop", workspaceId: ws.id });
    const data = await exportAccount(db, ana);
    expect(data.account).not.toHaveProperty("passwordHash");
    expect(data.projects).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain(ana.passwordHash);
    const cookie = await signIn();
    const r = await call(exportRoute.GET, "GET", { cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/attachment; filename="archly-account-/);
    expect(JSON.parse(r.text).format).toBe("archly-account-export@1");
  });

  it("checks the email and password, deletes the account and its data, and signs out", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    const p = await createProject(db, ana, { name: "Shop", workspaceId: ws.id });
    const cookie = await signIn();
    expect((await call(deleteRoute.POST, "POST", { cookie, body: { email: "x@example.com", password: "a good password" } })).status).toBe(400);
    expect((await call(deleteRoute.POST, "POST", { cookie, body: { email: ana.email, password: "wrong" } })).status).toBe(400);
    const r = await call(deleteRoute.POST, "POST", { cookie, body: { email: "ANA@example.com", password: "a good password" } });
    expect(r.status).toBe(200);
    expect(await db.users.findOne({ id: "ana" })).toBeNull();
    expect(await db.projects.findOne({ id: p.id })).toBeNull();
    expect(await db.workspaces.findOne({ id: ws.id })).toBeNull();
    expect(await db.sessions.count({ userId: "ana" })).toBe(0);
    expect(await db.audit.count({ action: "account.deleted" })).toBe(1);
    expect(await sessionUser(asReq(cookie))).toBeNull();
  });

  it("refuses while the person owns a workspace with other members", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    await db.members.insert({ id: "m2", workspaceId: ws.id, userId: "ben", role: "editor", createdAt: 1 });
    const e = await deleteAccount(db, ana, { email: ana.email, password: "a good password" }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(HttpError);
    expect((e as HttpError).status).toBe(409);
    expect(await db.users.findOne({ id: "ana" })).not.toBeNull();
  });
});
