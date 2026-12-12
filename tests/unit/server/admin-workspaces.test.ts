import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import * as adminRoute from "@/app/api/admin/[section]/route";
import { listWorkspaces, workspaceDetail } from "@/server/admin/workspaces";
import { authSecret, createSessionToken } from "@/server/auth";
import { adminSetWorkspaceLimits, adminSetWorkspaceStatus, workspacePlan } from "@/server/billing/service";
import { setDbForTests } from "@/server/db";
import type { Db, UserRecord } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { HttpError } from "@/server/http";
import { createShare, sharedView } from "@/server/projects/sharing";
import { createProject, viewableProject } from "@/server/projects/service";
import { ensurePersonalWorkspace } from "@/server/workspaces/service";

let db: Db;
const root: UserRecord = { id: "root", email: "root@example.com", name: "Root", passwordHash: "x", createdAt: 1, role: "admin" };
const ana: UserRecord = { id: "ana", email: "ana@example.com", name: "Ana", passwordHash: "x", createdAt: 2 };

beforeEach(async () => {
  db = await createMemoryDb();
  setDbForTests(db);
  for (const u of [root, ana]) await db.users.insert({ ...u });
});

async function status(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
}

describe("admin sections", () => {
  it("the server page accepts every section the console shows", async () => {
    const { ADMIN_SECTIONS } = await import("@/components/admin/console");
    const page = readFileSync(join(process.cwd(), "src/app/admin/page.tsx"), "utf8");
    for (const s of ADMIN_SECTIONS) expect(page, `section "${s}" missing from src/app/admin/page.tsx`).toContain(`"${s}"`);
  });
});

describe("admin workspaces", () => {
  it("lists workspaces with owner, members, projects and AI usage, and shows one in detail", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    await createProject(db, ana, { name: "Shop", workspaceId: ws.id });
    const rows = await listWorkspaces(db);
    const row = rows.find((r) => r.id === ws.id)!;
    expect(row).toMatchObject({ ownerEmail: "ana@example.com", members: 1, projects: 1, status: "active", hasOverrides: false });
    const d = await workspaceDetail(db, ws.id);
    expect(d.members[0]).toMatchObject({ email: "ana@example.com", role: "owner" });
    expect(d.projects.map((p) => p.name)).toEqual(["Shop"]);
  });

  it("applies per-workspace limit overrides on top of the plan, and resets them", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    await adminSetWorkspaceLimits(db, root, ws.id, { projects: 1, githubIssues: false });
    const fresh = (await db.workspaces.findOne({ id: ws.id }))!;
    const plan = await workspacePlan(db, fresh);
    expect(plan.limits.projects).toBe(1);
    expect(plan.limits.githubIssues).toBe(false);
    await createProject(db, ana, { name: "One", workspaceId: ws.id });
    expect(await status(createProject(db, ana, { name: "Two", workspaceId: ws.id }))).toBe(402);
    await adminSetWorkspaceLimits(db, root, ws.id, null);
    expect(await status(createProject(db, ana, { name: "Two", workspaceId: ws.id }))).toBe(200);
    expect(await db.audit.count({ action: "workspace.limits" })).toBe(2);
  });

  it("suspends a workspace: its projects and share links stop working until it is reactivated", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    const p = await createProject(db, ana, { name: "Shop", workspaceId: ws.id });
    const share = await createShare(db, ana.id, p.id, "view");
    await adminSetWorkspaceStatus(db, root, ws.id, "suspended", "abuse report");
    expect(await status(viewableProject(db, ana.id, p.id))).toBe(403);
    expect(await status(createProject(db, ana, { name: "New", workspaceId: ws.id }))).toBe(403);
    expect(await status(sharedView(db, share.token, null))).toBe(404);
    await adminSetWorkspaceStatus(db, root, ws.id, "active");
    expect(await status(viewableProject(db, ana.id, p.id))).toBe(200);
    expect(await db.audit.count({ action: "workspace.suspended" })).toBe(1);
    expect(await db.audit.count({ action: "workspace.reactivated" })).toBe(1);
  });

  it("is admin-only over HTTP and validates the PATCH", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    const call = (who: string, method: "GET" | "PATCH", body?: unknown, query = "") =>
      (method === "GET" ? adminRoute.GET : adminRoute.PATCH)(
        new Request(`http://localhost/api/admin/workspaces${query}`, {
          method,
          headers: {
            cookie: `archly_session=${createSessionToken(who, authSecret())}`,
            host: "localhost",
            "content-type": "application/json",
            "x-forwarded-for": "10.8.0.1",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
        { params: Promise.resolve({ section: "workspaces" }) },
      );
    expect((await call("ana", "GET")).status).toBe(404);
    expect((await call("root", "GET")).status).toBe(200);
    expect((await call("root", "GET", undefined, `?id=${ws.id}`)).status).toBe(200);
    expect((await call("root", "PATCH", { id: ws.id, limits: { projects: -1 } })).status).toBe(400);
    const ok = await call("root", "PATCH", { id: ws.id, status: "suspended", reason: "test", limits: { members: null } });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { detail: { workspace: { status: string }; overrides: Record<string, unknown> } };
    expect(body.detail.workspace.status).toBe("suspended");
    expect(body.detail.overrides).toEqual({ members: null });
  });
});
