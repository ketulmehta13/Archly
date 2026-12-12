import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAID_PLANS_ENABLED } from "@/core/plans";
import * as register from "@/app/api/auth/register/route";
import * as projects from "@/app/api/projects/route";
import * as manual from "@/app/api/projects/[id]/manual/route";
import * as github from "@/app/api/projects/[id]/github/route";
import { setDbForTests } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { openPullRequest } from "@/server/github";
import { HttpError } from "@/server/http";
import { starterSchema } from "@/lib/starter";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const TOKEN = "ghp_" + "a".repeat(36);

/** In-memory GitHub: records calls and answers the endpoints openPullRequest uses. */
function fakeGitHub(opts: { existingBranch?: string; existingFile?: string; status?: number } = {}) {
  const calls: { method: string; url: string; auth: string | null; body: Json | null }[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Json) : null;
    calls.push({ method, url, auth: new Headers(init?.headers).get("authorization"), body });
    const res = (status: number, data: Json) => new Response(JSON.stringify(data), { status });
    if (opts.status) return res(opts.status, { message: "nope" });
    const path = url.replace("https://api.github.com", "");
    if (method === "GET" && path === "/repos/acme/shop") return res(200, { default_branch: "trunk" });
    if (method === "GET" && path.startsWith("/repos/acme/shop/git/ref/heads/")) return res(200, { object: { sha: "abc123" } });
    if (method === "POST" && path === "/repos/acme/shop/git/refs")
      return body!.ref === `refs/heads/${opts.existingBranch}` ? res(422, { message: "exists" }) : res(201, {});
    if (method === "GET" && path.includes("/contents/"))
      return opts.existingFile && path.includes(opts.existingFile) ? res(200, { sha: "file-sha" }) : res(404, {});
    if (method === "PUT" && path.includes("/contents/")) return res(201, {});
    if (method === "POST" && path === "/repos/acme/shop/pulls")
      return res(201, { html_url: "https://github.com/acme/shop/pull/7", number: 7 });
    return res(500, { message: `unexpected ${method} ${path}` });
  }) as typeof fetch;
  return { impl, calls };
}

describe("openPullRequest", () => {
  it("branches from the default branch, commits files and opens the PR", async () => {
    const gh = fakeGitHub({ existingBranch: "archly/x", existingFile: "schema.prisma" });
    const r = await openPullRequest({
      token: TOKEN,
      repo: "acme/shop",
      branch: "archly/x",
      title: "T",
      body: "B",
      files: [
        { path: "migrations/1_x.sql", content: "CREATE TABLE t ();" },
        { path: "prisma/schema.prisma", content: "model T {}" },
      ],
      fetchImpl: gh.impl,
    });
    expect(r).toEqual({ url: "https://github.com/acme/shop/pull/7", number: 7, branch: "archly/x-2", base: "trunk" });
    expect(gh.calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(gh.calls.every((c) => c.url.startsWith("https://api.github.com/"))).toBe(true);
    const puts = gh.calls.filter((c) => c.method === "PUT");
    expect(Buffer.from(puts[0]!.body!.content, "base64").toString()).toBe("CREATE TABLE t ();");
    expect(puts[0]!.body).not.toHaveProperty("sha");
    expect(puts[1]!.body!.sha).toBe("file-sha");
    expect(gh.calls.at(-1)!.body).toEqual({ title: "T", head: "archly/x-2", base: "trunk", body: "B" });
  });

  it("explains auth failures without echoing the token", async () => {
    const gh = fakeGitHub({ status: 401 });
    const err = await openPullRequest({
      token: TOKEN,
      repo: "acme/shop",
      branch: "b",
      title: "T",
      body: "B",
      files: [],
      fetchImpl: gh.impl,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).message).toContain("rejected the token");
    expect((err as HttpError).message).not.toContain(TOKEN);
  });

  it("rejects unsafe repositories and paths before calling GitHub", async () => {
    const gh = fakeGitHub();
    const base = { token: TOKEN, branch: "b", title: "T", body: "B", fetchImpl: gh.impl };
    await expect(openPullRequest({ ...base, repo: "../etc", files: [] })).rejects.toThrow("owner/name");
    await expect(
      openPullRequest({ ...base, repo: "acme/shop", files: [{ path: "../x.sql", content: "" }] }),
    ).rejects.toThrow("Invalid file path");
    expect(gh.calls).toHaveLength(0);
  });
});

describe("POST /api/projects/:id/github", () => {
  let cookie: string;
  let id: string;
  let ip = 0;
  const call = async (handler: unknown, body: unknown, c = cookie) => {
    const req = new Request("http://localhost/api/x", {
      method: "POST",
      headers: { "content-type": "application/json", host: "localhost", cookie: c, "x-forwarded-for": `10.3.0.${ip++}` },
      body: JSON.stringify(body),
    });
    const res = await (handler as Handler)(req, { params: Promise.resolve({ id }) });
    return { status: res.status, data: (await res.json()) as Json };
  };

  let db: Awaited<ReturnType<typeof createMemoryDb>>;
  beforeEach(async () => {
    db = await createMemoryDb();
    setDbForTests(db);
    const reg = await (register.POST as unknown as Handler)(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost", "x-forwarded-for": "10.3.1.1" },
        body: JSON.stringify({ email: "gh@example.com", password: "correct horse battery" }),
      }),
      { params: Promise.resolve({}) },
    );
    cookie = reg.headers.get("set-cookie")!.split(";")[0]!;
    id = (await call(projects.POST, { name: "Shop API", schema: starterSchema() })).data.project.id;
    // Pull requests are a Pro feature.
    for (const w of await db.workspaces.find({})) await db.workspaces.update({ id: w.id }, { plan: "pro" });
  });

  it.runIf(PAID_PLANS_ENABLED)("refuses on the Free plan with a plan_limit error", async () => {
    vi.stubGlobal("fetch", fakeGitHub().impl);
    for (const w of await db.workspaces.find({})) await db.workspaces.update({ id: w.id }, { plan: "free" });
    const r = await call(github.POST, { token: TOKEN, repo: "acme/shop", from: "empty" });
    expect(r.status).toBe(402);
    expect(r.data.details.code).toBe("plan_limit");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens a PR with the migration and schema.prisma", async () => {
    const gh = fakeGitHub();
    vi.stubGlobal("fetch", gh.impl);
    await call(manual.POST, {
      label: "Add phone",
      ops: [{ op: "addColumn", table: "users", column: { name: "phone", type: { kind: "text" }, nullable: true } }],
    });
    const r = await call(github.POST, { token: TOKEN, repo: "acme/shop", base: "main", from: 1 });
    expect(r.status).toBe(201);
    expect(r.data.pr.url).toBe("https://github.com/acme/shop/pull/7");
    expect(r.data.files[0]).toMatch(/^migrations\/\d{14}_shop-api\.sql$/);
    expect(r.data.files[1]).toBe("prisma/schema.prisma");
    const migration = gh.calls.find((c) => c.method === "PUT" && c.url.includes("migrations"))!;
    expect(Buffer.from(migration.body!.content, "base64").toString()).toContain("ADD COLUMN phone");
    expect(JSON.stringify(r.data)).not.toContain(TOKEN);
  });

  it("validates input and refuses empty migrations", async () => {
    vi.stubGlobal("fetch", fakeGitHub().impl);
    expect((await call(github.POST, { token: "short", repo: "acme/shop", from: 1 })).status).toBe(400);
    expect((await call(github.POST, { token: TOKEN, repo: "acme", from: 1 })).status).toBe(400);
    expect((await call(github.POST, { token: TOKEN, repo: "acme/shop", from: 1, prismaPath: "/etc/passwd" })).status).toBe(400);
    const none = await call(github.POST, { token: TOKEN, repo: "acme/shop", from: 1 });
    expect(none.status).toBe(400);
    expect(none.data.error).toContain("no changes");
    expect((await call(github.POST, { token: TOKEN, repo: "acme/shop", from: "empty" })).status).toBe(201);
    expect((await call(github.POST, { token: TOKEN, repo: "acme/shop", from: 1 }, "dd_session=bogus")).status).toBe(401);
  });
});
