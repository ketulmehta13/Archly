import { beforeEach, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as projects from "@/app/api/projects/route";
import * as project from "@/app/api/projects/[id]/route";
import * as comments from "@/app/api/projects/[id]/comments/route";
import * as comment from "@/app/api/projects/[id]/comments/[commentId]/route";
import * as shares from "@/app/api/projects/[id]/shares/route";
import * as share from "@/app/api/projects/[id]/shares/[shareId]/route";
import * as shared from "@/app/api/share/[token]/route";
import * as sharedComments from "@/app/api/share/[token]/comments/route";
import * as sharedComment from "@/app/api/share/[token]/comments/[commentId]/route";
import { setDbForTests } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { starterSchema } from "@/lib/starter";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let ip = 0;
async function call(
  handler: unknown,
  method: string,
  opts: { body?: unknown; cookie?: string; params?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.1.0.${ip++ % 250}`, host: "localhost" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  const req = new Request("http://localhost/api/x", {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve(opts.params ?? {}) });
  return { status: res.status, data: (await res.json()) as Json };
}

async function signUp(email: string) {
  const req = new Request("http://localhost/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost", "x-forwarded-for": `10.2.0.${ip++ % 250}` },
    body: JSON.stringify({ email, password: "correct horse battery" }),
  });
  const res = await (register.POST as unknown as Handler)(req, { params: Promise.resolve({}) });
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

let owner: string;
let other: string;
let id: string;
let usersTable: string;

beforeEach(async () => {
  setDbForTests(await createMemoryDb());
  owner = await signUp("owner@example.com");
  other = await signUp("other@example.com");
  const schema = starterSchema();
  usersTable = schema.tables.find((t) => t.name === "users")!.id;
  const r = await call(projects.POST, "POST", { cookie: owner, body: { name: "Shop", schema } });
  id = r.data.project.id;
});

describe("share links", () => {
  it("only the owner can create, list and revoke links", async () => {
    expect((await call(shares.POST, "POST", { params: { id }, body: { role: "view" } })).status).toBe(401);
    expect((await call(shares.POST, "POST", { cookie: other, params: { id }, body: { role: "view" } })).status).toBe(404);
    expect((await call(shares.GET, "GET", { cookie: other, params: { id } })).status).toBe(404);

    const created = await call(shares.POST, "POST", { cookie: owner, params: { id }, body: { role: "view" } });
    expect(created.status).toBe(201);
    expect(created.data.share.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect((await call(shares.POST, "POST", { cookie: owner, params: { id }, body: { role: "edit" } })).status).toBe(400);

    const shareId = created.data.share.id;
    expect((await call(share.DELETE, "DELETE", { cookie: other, params: { id, shareId } })).status).toBe(404);
    expect((await call(shares.GET, "GET", { cookie: owner, params: { id } })).data.shares).toHaveLength(1);
    expect((await call(share.DELETE, "DELETE", { cookie: owner, params: { id, shareId } })).status).toBe(200);
    expect((await call(shares.GET, "GET", { cookie: owner, params: { id } })).data.shares).toHaveLength(0);
    expect((await call(shared.GET, "GET", { params: { token: created.data.share.token } })).status).toBe(404);
  });

  it("serves a read-only view without owner details", async () => {
    const { token } = (await call(shares.POST, "POST", { cookie: owner, params: { id }, body: { role: "view" } })).data
      .share;
    const view = await call(shared.GET, "GET", { params: { token } });
    expect(view.status).toBe(200);
    expect(view.data.role).toBe("view");
    expect(view.data.project.name).toBe("Shop");
    expect(view.data.project.schema.tables.length).toBeGreaterThan(0);
    expect(Object.keys(view.data.project).sort()).toEqual(["dialect", "name", "positions", "schema", "updatedAt"]);
    expect((await call(shared.GET, "GET", { params: { token: "nope" } })).status).toBe(404);
    expect((await call(shared.GET, "GET", { params: { token: "x".repeat(32) } })).status).toBe(404);

    const write = await call(sharedComments.POST, "POST", {
      params: { token },
      body: { target: null, body: "hi", authorName: "Guest" },
    });
    expect(write.status).toBe(403);
  });

  it("lets comment links add comments anchored to tables", async () => {
    const { token } = (await call(shares.POST, "POST", { cookie: owner, params: { id }, body: { role: "comment" } }))
      .data.share;

    const anonymous = await call(sharedComments.POST, "POST", { params: { token }, body: { target: null, body: "hi" } });
    expect(anonymous.status).toBe(400);
    const badTarget = await call(sharedComments.POST, "POST", {
      params: { token },
      body: { target: "tbl_nope", body: "hi", authorName: "Grace" },
    });
    expect(badTarget.status).toBe(400);

    const guest = await call(sharedComments.POST, "POST", {
      params: { token },
      body: { target: usersTable, body: "Should email be unique?", authorName: "Grace" },
    });
    expect(guest.status).toBe(201);
    expect(guest.data.comment).toMatchObject({ authorName: "Grace", target: usersTable, mine: false });

    const signedIn = await call(sharedComments.POST, "POST", {
      cookie: other,
      params: { token },
      body: { target: null, body: "Looks good", authorName: "Spoofed" },
    });
    expect(signedIn.data.comment).toMatchObject({ authorName: "other", mine: true });

    // Authors can delete their own comments through the link; others can't.
    const guestId = guest.data.comment.id;
    expect((await call(sharedComment.DELETE, "DELETE", { cookie: other, params: { token, commentId: guestId } })).status).toBe(404);
    const mineId = signedIn.data.comment.id;
    expect((await call(sharedComment.DELETE, "DELETE", { cookie: other, params: { token, commentId: mineId } })).status).toBe(200);

    // The owner sees every comment and can remove any of them.
    const list = await call(comments.GET, "GET", { cookie: owner, params: { id } });
    expect(list.data.comments.map((c: Json) => c.body)).toEqual(["Should email be unique?"]);
    expect(list.data.comments[0].mine).toBe(true);
    expect((await call(comments.GET, "GET", { cookie: other, params: { id } })).status).toBe(404);
    const reply = await call(comments.POST, "POST", { cookie: owner, params: { id }, body: { target: usersTable, body: "Yes" } });
    expect(reply.status).toBe(201);
    expect((await call(comment.DELETE, "DELETE", { cookie: owner, params: { id, commentId: guestId } })).status).toBe(200);
    expect((await call(shared.GET, "GET", { params: { token } })).data.comments.map((c: Json) => c.body)).toEqual(["Yes"]);
  });

  it("removes links and comments with the project", async () => {
    const { token } = (await call(shares.POST, "POST", { cookie: owner, params: { id }, body: { role: "comment" } }))
      .data.share;
    await call(project.DELETE, "DELETE", { cookie: owner, params: { id } });
    expect((await call(shared.GET, "GET", { params: { token } })).status).toBe(404);
  });
});
