import { beforeEach, describe, expect, it, vi } from "vitest";
import * as authMe from "@/app/api/auth/route";
import * as login from "@/app/api/auth/login/route";
import * as logout from "@/app/api/auth/logout/route";
import * as register from "@/app/api/auth/register/route";
import * as projects from "@/app/api/projects/route";
import * as project from "@/app/api/projects/[id]/route";
import * as draft from "@/app/api/projects/[id]/ai/draft/route";
import * as apply from "@/app/api/projects/[id]/apply/route";
import * as diff from "@/app/api/projects/[id]/diff/route";
import * as duplicate from "@/app/api/projects/[id]/duplicate/route";
import * as exportRoute from "@/app/api/projects/[id]/export/route";
import * as manual from "@/app/api/projects/[id]/manual/route";
import * as messages from "@/app/api/projects/[id]/messages/route";
import * as redo from "@/app/api/projects/[id]/redo/route";
import * as undo from "@/app/api/projects/[id]/undo/route";
import * as versions from "@/app/api/projects/[id]/versions/route";
import * as restore from "@/app/api/projects/[id]/versions/[n]/restore/route";
import { createSessionToken, hashPassword, verifyPassword, verifySessionToken } from "@/server/auth";
import { setDbForTests } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { starterSchema } from "@/lib/starter";

vi.stubEnv("MOCK_AI", "1");

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let ipCounter = 0;

async function call(
  handler: unknown,
  method: string,
  opts: { body?: unknown; cookie?: string; params?: Record<string, string>; query?: string; origin?: string } = {},
) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.0.0.${ipCounter++ % 250}`, host: "localhost" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.origin) headers.origin = opts.origin;
  const req = new Request(`http://localhost/api/x${opts.query ?? ""}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve(opts.params ?? {}) });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // plain-text responses (export / sql)
  }
  return { status: res.status, data: data as Json, headers: res.headers };
}

async function signUp(email: string) {
  const r = await call(register.POST, "POST", { body: { email, password: "correct horse battery" } });
  expect(r.status).toBe(201);
  const cookie = r.headers.get("set-cookie")!.split(";")[0]!;
  return { cookie, user: r.data.user as Json };
}

beforeEach(async () => {
  setDbForTests(await createMemoryDb());
});

describe("auth primitives", () => {
  it("hashes and verifies passwords", async () => {
    const h = await hashPassword("s3cret-password");
    expect(h).toMatch(/^scrypt\$/);
    expect(await verifyPassword("s3cret-password", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
  });

  it("signs session tokens and rejects tampering and expiry", () => {
    const secret = "x".repeat(40);
    const t = createSessionToken("usr_1", secret, 0);
    expect(verifySessionToken(t, secret, 1000)).toBe("usr_1");
    expect(verifySessionToken(`${t}x`, secret, 1000)).toBeNull();
    expect(verifySessionToken(t, "y".repeat(40), 1000)).toBeNull();
    expect(verifySessionToken(t, secret, 31 * 24 * 3600 * 1000)).toBeNull();
  });
});

describe("auth routes", () => {
  it("registers, reports the session, logs in and out", async () => {
    const { cookie, user } = await signUp("Ada@Example.com");
    expect(user.email).toBe("ada@example.com");
    expect(user).not.toHaveProperty("passwordHash");

    expect((await call(authMe.GET, "GET", { cookie })).data.user.email).toBe("ada@example.com");
    expect((await call(authMe.GET, "GET")).data.user).toBeNull();

    const dup = await call(register.POST, "POST", { body: { email: "ada@example.com", password: "another-password" } });
    expect(dup.status).toBe(409);

    const bad = await call(login.POST, "POST", { body: { email: "ada@example.com", password: "nope-nope" } });
    expect(bad.status).toBe(401);
    const unknown = await call(login.POST, "POST", { body: { email: "who@example.com", password: "nope-nope" } });
    expect(unknown.status).toBe(401);
    expect(unknown.data.error).toBe(bad.data.error);

    const ok = await call(login.POST, "POST", { body: { email: "ADA@example.com", password: "correct horse battery" } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/archly_session=.+HttpOnly; SameSite=Lax/);

    const out = await call(logout.POST, "POST", { cookie });
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
  });

  it("validates registration input", async () => {
    expect((await call(register.POST, "POST", { body: { email: "nope", password: "long enough" } })).status).toBe(400);
    expect((await call(register.POST, "POST", { body: { email: "a@b.co", password: "short" } })).status).toBe(400);
  });

  it("refuses cross-origin writes", async () => {
    const r = await call(register.POST, "POST", {
      body: { email: "a@b.co", password: "long enough" },
      origin: "https://evil.example",
    });
    expect(r.status).toBe(403);
  });
});

describe("projects", () => {
  it("requires a session", async () => {
    expect((await call(projects.GET, "GET")).status).toBe(401);
    expect((await call(projects.POST, "POST", { body: {} })).status).toBe(401);
  });

  it("creates, lists, updates, duplicates and deletes", async () => {
    const { cookie } = await signUp("ada@example.com");
    const created = await call(projects.POST, "POST", { cookie, body: { name: "Shop", schema: starterSchema() } });
    expect(created.status).toBe(201);
    const id = created.data.project.id as string;
    expect(created.data.project.currentVersion).toBe(1);

    const list = await call(projects.GET, "GET", { cookie });
    expect(list.data.projects).toHaveLength(1);
    expect(list.data.projects[0]).toMatchObject({ name: "Shop", tables: 4 });

    const patched = await call(project.PATCH, "PATCH", {
      cookie,
      params: { id },
      body: { name: "Shop v2", positions: { a: { x: 1, y: 2 } }, revision: created.data.project.revision },
    });
    expect(patched.status).toBe(200);
    expect(patched.data.project.name).toBe("Shop v2");

    // A stale revision is a conflict, not a silent overwrite.
    const stale = await call(project.PATCH, "PATCH", {
      cookie,
      params: { id },
      body: { name: "Lost update", revision: created.data.project.revision },
    });
    expect(stale.status).toBe(409);

    const dup = await call(duplicate.POST, "POST", { cookie, params: { id } });
    expect(dup.status).toBe(201);
    expect(dup.data.project.name).toBe("Shop v2 (copy)");

    expect((await call(project.DELETE, "DELETE", { cookie, params: { id } })).status).toBe(200);
    expect((await call(project.GET, "GET", { cookie, params: { id } })).status).toBe(404);
    expect((await call(projects.GET, "GET", { cookie })).data.projects).toHaveLength(1);
  });

  it("creates a project from a template, built on the server", async () => {
    const { cookie } = await signUp("ada@example.com");
    const r = await call(projects.POST, "POST", { cookie, body: { name: "My CRM", dialect: "mysql", template: "crm" } });
    expect(r.status).toBe(201);
    expect(r.data.project.dialect).toBe("mysql");
    expect(r.data.project.schema.tables.map((t: Json) => t.name)).toContain("deals");
    const v = await call(versions.GET, "GET", { cookie, params: { id: r.data.project.id } });
    expect(v.data.versions[0]).toMatchObject({ n: 1, label: "Template: CRM", source: "initial" });

    expect((await call(projects.POST, "POST", { cookie, body: { name: "x", template: "nope" } })).status).toBe(400);
    const both = await call(projects.POST, "POST", { cookie, body: { name: "x", template: "blog", schema: starterSchema() } });
    expect(both.status).toBe(400);
  });

  it("rejects invalid schemas", async () => {
    const { cookie } = await signUp("ada@example.com");
    const s = starterSchema();
    const broken = { ...s, relations: [{ ...s.relations[0]!, to: { tableId: "tbl_missing", columnIds: ["c"] } }] };
    expect((await call(projects.POST, "POST", { cookie, body: { name: "x", schema: broken } })).status).toBe(400);
  });

  it("never exposes another user's project", async () => {
    const ada = await signUp("ada@example.com");
    const bob = await signUp("bob@example.com");
    const { data } = await call(projects.POST, "POST", { cookie: ada.cookie, body: { name: "Secret" } });
    const id = data.project.id as string;
    const attempts: [unknown, string, unknown][] = [
      [project.GET, "GET", undefined],
      [project.PATCH, "PATCH", { name: "pwned" }],
      [project.DELETE, "DELETE", undefined],
      [duplicate.POST, "POST", undefined],
      [versions.GET, "GET", undefined],
      [manual.POST, "POST", {}],
      [undo.POST, "POST", {}],
      [messages.GET, "GET", undefined],
      [exportRoute.GET, "GET", undefined],
      [diff.GET, "GET", undefined],
    ];
    for (const [h, method, body] of attempts)
      expect((await call(h, method, { cookie: bob.cookie, params: { id }, body })).status).toBe(404);
    expect((await call(projects.GET, "GET", { cookie: bob.cookie })).data.projects).toEqual([]);
    expect((await call(project.GET, "GET", { cookie: ada.cookie, params: { id } })).data.project.name).toBe("Secret");
  });
});

describe("versions, drafts, undo/redo", () => {
  async function setup() {
    const { cookie } = await signUp("ada@example.com");
    const { data } = await call(projects.POST, "POST", { cookie, body: { name: "Shop", schema: starterSchema() } });
    return { cookie, id: data.project.id as string };
  }

  it("drafts with the AI without applying, then applies a subset as a version", async () => {
    const { cookie, id } = await setup();
    const d = await call(draft.POST, "POST", {
      cookie,
      params: { id },
      body: { message: "add a reviews table with product_id, user_id, rating and body" },
    });
    expect(d.status).toBe(200);
    expect(d.data.assistant.draft.status).toBe("pending");
    const ops = d.data.assistant.draft.ops as unknown[];
    expect(ops.length).toBeGreaterThan(1);

    // Nothing applied yet.
    expect((await call(project.GET, "GET", { cookie, params: { id } })).data.project.currentVersion).toBe(1);

    const applied = await call(apply.POST, "POST", {
      cookie,
      params: { id },
      body: { ops: ops.slice(0, 1), messageId: d.data.assistant.id },
    });
    expect(applied.status).toBe(200);
    expect(applied.data.version).toMatchObject({ n: 2, source: "ai", parent: 1 });
    expect(applied.data.version.label).toMatch(/^AI: add a reviews table/);
    expect(applied.data.project.schema.tables.map((t: { name: string }) => t.name)).toContain("reviews");

    const msgs = await call(messages.GET, "GET", { cookie, params: { id } });
    expect(msgs.data.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
    expect(msgs.data.messages[1].draft.status).toBe("applied");
  });

  it("drafts requirements with the scoped agent, per-module chat, and applies them as a requirements version", async () => {
    const { cookie, id } = await setup();
    const dbDraft = await call(draft.POST, "POST", { cookie, params: { id }, body: { message: "add phone to users" } });
    expect(dbDraft.data.assistant.draft.status).toBe("pending");

    const d = await call(draft.POST, "POST", {
      cookie,
      params: { id },
      body: { message: "a booking app for a yoga studio", module: "requirements" },
    });
    expect(d.status).toBe(200);
    expect(d.data.assistant.module).toBe("requirements");
    const ops = d.data.assistant.draft.ops as { op: string }[];
    expect(ops.every((o) => !["addTable", "addColumn", "dropTable"].includes(o.op))).toBe(true);

    // The database draft is still pending: drafts only supersede drafts of the same module.
    const msgs = await call(messages.GET, "GET", { cookie, params: { id } });
    expect(msgs.data.messages[1].draft.status).toBe("pending");

    const applied = await call(apply.POST, "POST", { cookie, params: { id }, body: { ops, messageId: d.data.assistant.id } });
    expect(applied.status).toBe(200);
    expect(applied.data.version.module).toBe("requirements");
    expect(applied.data.project.spec.requirements.appName).toBe("Slotly");
    // Persisted: a fresh read migrates and returns the same spec.
    const fresh = await call(project.GET, "GET", { cookie, params: { id } });
    expect(fresh.data.project.spec.requirements.features.length).toBeGreaterThan(2);
  });

  it("drafts with the design agent, which may only change the design", async () => {
    const { cookie, id } = await setup();
    const d = await call(draft.POST, "POST", {
      cookie,
      params: { id },
      body: { message: "playful, for a kids' reading app", module: "design" },
    });
    expect(d.status).toBe(200);
    expect(d.data.assistant.module).toBe("design");
    const ops = d.data.assistant.draft.ops as { op: string }[];
    expect(ops).toEqual([{ op: "applyPreset", preset: "playful" }]);
    const applied = await call(apply.POST, "POST", { cookie, params: { id }, body: { ops, messageId: d.data.assistant.id } });
    expect(applied.status).toBe(200);
    expect(applied.data.version.module).toBe("design");
    expect(applied.data.project.spec.design.presetId).toBe("playful");
  });

  it("refuses an unknown module", async () => {
    const { cookie, id } = await setup();
    const r = await call(draft.POST, "POST", { cookie, params: { id }, body: { message: "x", module: "export" } });
    expect(r.status).toBe(400);
  });

  it("rejects ops that don't apply", async () => {
    const { cookie, id } = await setup();
    const r = await call(apply.POST, "POST", {
      cookie,
      params: { id },
      body: { ops: [{ op: "dropTable", table: "nope" }] },
    });
    expect(r.status).toBe(422);
  });

  it("checkpoints, restores, undoes and redoes", async () => {
    const { cookie, id } = await setup();
    const m = await call(manual.POST, "POST", {
      cookie,
      params: { id },
      body: {
        label: "Add notes",
        ops: [{ op: "addTable", name: "notes", columns: [{ name: "id", type: { kind: "int" } }] }],
      },
    });
    expect(m.data.version).toMatchObject({ n: 2, label: "Add notes", source: "manual" });

    // Nothing new since v2 → no version.
    expect((await call(manual.POST, "POST", { cookie, params: { id }, body: {} })).data.version).toBeNull();

    const r = await call(restore.POST, "POST", { cookie, params: { id, n: "1" }, body: {} });
    expect(r.data.version).toMatchObject({ n: 3, source: "restore" });
    expect(r.data.project.schema.tables.some((t: { name: string }) => t.name === "notes")).toBe(false);

    const u = await call(undo.POST, "POST", { cookie, params: { id }, body: {} });
    expect(u.data.project.currentVersion).toBe(2);
    expect(u.data.project.canRedo).toBe(true);
    const rd = await call(redo.POST, "POST", { cookie, params: { id }, body: {} });
    expect(rd.data.project.currentVersion).toBe(3);
    expect((await call(redo.POST, "POST", { cookie, params: { id }, body: {} })).status).toBe(409);

    const list = await call(versions.GET, "GET", { cookie, params: { id } });
    expect(list.data.versions.map((v: { n: number }) => v.n)).toEqual([1, 2, 3]);
  });

  it("serves migration diffs and exports", async () => {
    const { cookie, id } = await setup();
    await call(manual.POST, "POST", {
      cookie,
      params: { id },
      body: { ops: [{ op: "renameTable", table: "products", to: "items" }] },
    });
    const d = await call(diff.GET, "GET", { cookie, params: { id }, query: "?from=1&to=2" });
    expect(d.data.statements).toEqual(["ALTER TABLE products RENAME TO items;"]);
    const sql = await call(diff.GET, "GET", { cookie, params: { id }, query: "?from=1&format=sql" });
    expect(sql.data).toContain("BEGIN;");

    const e = await call(exportRoute.GET, "GET", { cookie, params: { id }, query: "?format=prisma" });
    expect(e.status).toBe(200);
    expect(e.headers.get("content-disposition")).toBe('attachment; filename="shop.prisma"');
    expect(e.data).toContain("model Item");
    expect((await call(exportRoute.GET, "GET", { cookie, params: { id }, query: "?format=exe" })).status).toBe(400);
  });
});

describe("safeNext (post-login redirect)", () => {
  it("allows same-site paths and rejects anything else", async () => {
    const { safeNext } = await import("@/lib/safe-next");
    expect(safeNext("/p/abc")).toBe("/p/abc");
    expect(safeNext("/try")).toBe("/try");
    for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "/a\nb", undefined, 42])
      expect(safeNext(bad)).toBe("/projects");
  });
});
