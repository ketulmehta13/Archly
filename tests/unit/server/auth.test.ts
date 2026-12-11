import { beforeEach, describe, expect, it } from "vitest";
import * as authMe from "@/app/api/auth/route";
import * as forgot from "@/app/api/auth/forgot/route";
import * as login from "@/app/api/auth/login/route";
import * as logout from "@/app/api/auth/logout/route";
import * as projects from "@/app/api/projects/route";
import * as reset from "@/app/api/auth/reset/route";
import { authSecret, consumeToken, createSessionToken, issueToken } from "@/server/auth";
import { TOKEN_TTL_MS } from "@/server/auth/tokens";
import { setDbForTests } from "@/server/db";
import type { Db } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let ip = 0;
async function call(handler: unknown, method: string, body?: unknown, cookie?: string) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.1.0.${ip++ % 250}`, host: "localhost" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const req = new Request("http://localhost/api/x", {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve({}) });
  return { status: res.status, data: (await res.json()) as Json, headers: res.headers };
}

/**
 * A user exactly as stored before the Archly rename and the newer account
 * fields: only these five keys, with a hash made by the original scrypt code
 * for the password "legacy password 2025". It must keep working as-is.
 */
const LEGACY_USER = {
  id: "usr_legacy01",
  email: "legacy@example.com",
  name: "Legacy",
  passwordHash:
    "scrypt$16384$8$1$3u4kLyoRyDyYR92RuJsuOA$zA5DdSXbOMz3E8t5q_v7a_1AlmAYdFnj9Z3KwHzizXj10XMIO_B3yfF5TEgTw81L7UkfWKopBPJ1rjQaqrQQyA",
  createdAt: Date.UTC(2025, 0, 15),
};

let db: Db;
beforeEach(async () => {
  db = await createMemoryDb();
  await db.users.insert({ ...LEGACY_USER });
  setDbForTests(db);
});

const cookieOf = (headers: Headers) => headers.get("set-cookie")!.split(";")[0]!;

describe("existing accounts", () => {
  it("signs in a user created before the rename with their old password", async () => {
    const r = await call(login.POST, "POST", { email: "Legacy@Example.com ", password: "legacy password 2025" });
    expect(r.status).toBe(200);
    expect(r.data.user).toEqual({ id: LEGACY_USER.id, email: LEGACY_USER.email, name: LEGACY_USER.name });
    expect(cookieOf(r.headers)).toMatch(/^archly_session=/);
    const me = await call(authMe.GET, "GET", undefined, cookieOf(r.headers));
    expect(me.data.user.id).toBe(LEGACY_USER.id);
  });

  it("lets a pre-rename user with no workspace, verification, status or plan fields reach their projects", async () => {
    const r = await call(login.POST, "POST", { email: LEGACY_USER.email, password: "legacy password 2025" });
    expect(r.status).toBe(200);
    const list = await call(projects.GET, "GET", undefined, cookieOf(r.headers));
    expect(list.status).toBe(200);
    expect(list.data.projects).toEqual([]);
    expect(list.data.workspaceId).toBeTruthy();
    // Signing in keeps every original field; it only records when it happened.
    const { lastLoginAt, ...stored } = (await db.users.findOne({ id: LEGACY_USER.id }))!;
    expect(stored).toEqual(LEGACY_USER);
    expect(lastLoginAt).toBeGreaterThan(0);
  });

  it("still rejects a wrong password", async () => {
    const r = await call(login.POST, "POST", { email: LEGACY_USER.email, password: "not the password" });
    expect(r.status).toBe(401);
  });

  it("accepts a session cookie set under the old dd_session name", async () => {
    const token = createSessionToken(LEGACY_USER.id, authSecret());
    const me = await call(authMe.GET, "GET", undefined, `dd_session=${token}`);
    expect(me.data.user.id).toBe(LEGACY_USER.id);
  });

  it("clears both the current and the old cookie on sign-out", async () => {
    const r = await call(logout.POST, "POST");
    const cleared = r.headers.getSetCookie();
    expect(cleared.some((c) => c.startsWith("archly_session=;") && c.includes("Max-Age=0"))).toBe(true);
    expect(cleared.some((c) => c.startsWith("dd_session=;") && c.includes("Max-Age=0"))).toBe(true);
  });
});

describe("password reset", () => {
  it("answers the same for unknown emails and gives no link", async () => {
    const r = await call(forgot.POST, "POST", { email: "nobody@example.com" });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ ok: true, devResetUrl: null });
    expect(await db.tokens.count({})).toBe(0);
  });

  it("resets with the emailed link once, then signs in with the new password only", async () => {
    const asked = await call(forgot.POST, "POST", { email: LEGACY_USER.email });
    expect(asked.status).toBe(200);
    const token = new URL(asked.data.devResetUrl as string).searchParams.get("token")!;
    // Only a digest is stored, never the secret from the link.
    expect((await db.tokens.find({}))[0]!.id).not.toBe(token);

    const done = await call(reset.POST, "POST", { token, password: "brand new password" });
    expect(done.status).toBe(200);
    expect(cookieOf(done.headers)).toMatch(/^archly_session=/);

    expect((await call(reset.POST, "POST", { token, password: "another password" })).status).toBe(400);
    expect((await call(login.POST, "POST", { email: LEGACY_USER.email, password: "legacy password 2025" })).status).toBe(401);
    expect((await call(login.POST, "POST", { email: LEGACY_USER.email, password: "brand new password" })).status).toBe(200);
  });

  it("refuses short passwords and unknown tokens", async () => {
    expect((await call(reset.POST, "POST", { token: "abc", password: "short" })).status).toBe(400);
    expect((await call(reset.POST, "POST", { token: "not-a-real-token", password: "long enough pw" })).status).toBe(400);
  });

  it("expires tokens, keeps only the newest and never accepts another kind", async () => {
    const t0 = Date.UTC(2026, 0, 1);
    const first = await issueToken(db, LEGACY_USER.id, "reset", t0);
    const second = await issueToken(db, LEGACY_USER.id, "reset", t0);
    expect(await consumeToken(db, first, "reset", t0)).toBeNull();
    expect(await consumeToken(db, second, "verify", t0)).toBeNull();

    const late = await issueToken(db, LEGACY_USER.id, "reset", t0);
    expect(await consumeToken(db, late, "reset", t0 + TOKEN_TTL_MS.reset + 1)).toBeNull();

    const fresh = await issueToken(db, LEGACY_USER.id, "reset", t0);
    expect(await consumeToken(db, fresh, "reset", t0 + 1000)).toBe(LEGACY_USER.id);
    expect(await consumeToken(db, fresh, "reset", t0 + 1000)).toBeNull();
  });
});
