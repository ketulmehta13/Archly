import { beforeEach, describe, expect, it } from "vitest";
import { emptyExtras } from "@/core/spec/types";
import { createMemoryDb } from "@/server/db/memory";
import type { Db, UserRecord } from "@/server/db/types";
import { HttpError } from "@/server/http";
import {
  commitChange,
  createProject,
  deleteProject,
  extrasOf,
  listProjects,
  ownedProject,
  projectSpec,
  undo,
  updateProject,
  viewableProject,
} from "@/server/projects/service";
import {
  addMember,
  createWorkspace,
  ensurePersonalWorkspace,
  listWorkspaces,
  projectAccess,
  renameWorkspace,
  resolveWorkspace,
} from "@/server/workspaces/service";
import { starterSchema } from "@/lib/starter";
import { buildTemplate } from "@/core/templates";

let db: Db;
const user = (id: string, name: string): UserRecord => ({
  id,
  email: `${id}@example.com`,
  name,
  passwordHash: "x",
  createdAt: 1,
});
const ana = user("usr_ana", "Ana Lima");
const ben = user("usr_ben", "Ben");
const cy = user("usr_cy", "Cy");

async function status(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
}

beforeEach(async () => {
  db = await createMemoryDb();
  for (const u of [ana, ben, cy]) await db.users.insert(u);
});

describe("workspaces", () => {
  it("creates one personal workspace per user, named after them", async () => {
    const a = await ensurePersonalWorkspace(db, ana);
    const again = await ensurePersonalWorkspace(db, ana);
    expect(again.id).toBe(a.id);
    expect(a.name).toBe("Ana's workspace");
    expect(await listWorkspaces(db, ana)).toEqual([expect.objectContaining({ id: a.id, role: "owner", personal: true })]);
  });

  it("moves projects saved before workspaces existed into the owner's personal workspace", async () => {
    const now = Date.now();
    await db.projects.insert({
      id: "prj_legacy",
      ownerId: ana.id,
      name: "Old DraftDB project",
      dialect: "postgres",
      currentSchema: starterSchema(),
      positions: {},
      currentVersion: 1,
      latestVersion: 1,
      redo: [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });
    const { project, role } = await projectAccess(db, ana.id, "prj_legacy", "edit");
    expect(role).toBe("owner");
    expect(project.workspaceId).toBe((await ensurePersonalWorkspace(db, ana)).id);
    // Its spec migrates on read: the schema is spec.database, other sections are empty.
    expect(projectSpec(project).database).toEqual(starterSchema());
    expect(extrasOf(project)).toEqual(emptyExtras());
    // Nobody else can see it.
    expect(await status(projectAccess(db, ben.id, "prj_legacy", "view"))).toBe(404);
  });

  it("enforces viewer / editor / owner roles and hides projects from non-members", async () => {
    const team = await createWorkspace(db, ana, "Acme team");
    await addMember(db, team.id, ben.id, "editor");
    await addMember(db, team.id, cy.id, "viewer");
    const p = await createProject(db, ana, { name: "Shop", workspaceId: team.id });

    expect((await viewableProject(db, cy.id, p.id)).role).toBe("viewer");
    expect(await status(ownedProject(db, cy.id, p.id))).toBe(403);
    expect(await status(updateProject(db, cy.id, p.id, { name: "Hacked" }))).toBe(403);
    expect((await ownedProject(db, ben.id, p.id)).id).toBe(p.id);

    // Editors can't delete someone else's project; the owner can.
    expect(await status(deleteProject(db, ben.id, p.id))).toBe(403);
    expect(await status(renameWorkspace(db, ben.id, team.id, "Mine"))).toBe(403);

    // A stranger gets 404 for the project and the workspace's list.
    const stranger = user("usr_x", "X");
    await db.users.insert(stranger);
    expect(await status(viewableProject(db, stranger.id, p.id))).toBe(404);
    expect(await status(listProjects(db, stranger.id, team.id))).toBe(404);
    expect(await status(createProject(db, cy, { name: "Nope", workspaceId: team.id }))).toBe(403);

    await deleteProject(db, ana.id, p.id);
    expect(await listProjects(db, ana.id, team.id)).toEqual([]);
  });

  it("keeps each workspace's projects separate", async () => {
    const personal = await ensurePersonalWorkspace(db, ana);
    const team = await createWorkspace(db, ana, "Client work");
    await createProject(db, ana, { name: "Mine", workspaceId: personal.id });
    await createProject(db, ana, { name: "Client", workspaceId: team.id });
    expect((await listProjects(db, ana.id, personal.id)).map((p) => p.name)).toEqual(["Mine"]);
    expect((await listProjects(db, ana.id, team.id)).map((p) => p.name)).toEqual(["Client"]);
  });

  it("lists projects with their health score, module statuses and pitch for the dashboard", async () => {
    const personal = await ensurePersonalWorkspace(db, ana);
    await createProject(db, ana, { name: "Empty", workspaceId: personal.id });
    await createProject(db, ana, { name: "Shop", workspaceId: personal.id, schema: buildTemplate("ecommerce", "postgres") });
    const [shop, empty] = await listProjects(db, ana.id, personal.id);
    expect(empty!.name).toBe("Empty");
    expect(empty!.modules).toEqual(["empty", "empty", "empty", "empty", "empty"]);
    expect(empty!.pitch).toBe("");
    expect(shop!.modules[1]).not.toBe("empty");
    expect(shop!.health).toBeGreaterThan(empty!.health);
    expect(shop!.health).toBeLessThanOrEqual(100);
  });

  it("falls back to the personal workspace for a workspace you don't belong to", async () => {
    const other = await createWorkspace(db, ben, "Ben's team");
    const r = await resolveWorkspace(db, ana, other.id);
    expect(r.workspace.personal).toBe(true);
    expect(r.workspace.ownerId).toBe(ana.id);
  });
});

describe("spec persistence", () => {
  it("saves spec sections with versions and undoes them", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    const p = await createProject(db, ana, { name: "Gym", workspaceId: ws.id, schema: starterSchema() });
    const extras = { ...emptyExtras(), requirements: { ...emptyExtras().requirements, appName: "Gym Pro" } };

    // Autosave stores the extras without a version.
    const saved = await updateProject(db, ana.id, p.id, { spec: extras });
    expect(extrasOf(saved).requirements.appName).toBe("Gym Pro");

    // A checkpoint versions the whole spec.
    const v = await commitChange(db, ana, p.id, { kind: "checkpoint" }, { label: "Named the app", source: "manual" });
    expect(v.version?.spec?.requirements.appName).toBe("Gym Pro");

    // Undo goes back to version 1, which had no app name.
    const back = await undo(db, ana.id, p.id);
    expect(extrasOf(back).requirements.appName).toBe("");
  });

  it("applies database spec ops through the dispatcher and records the module", async () => {
    const ws = await ensurePersonalWorkspace(db, ana);
    const p = await createProject(db, ana, { name: "Gym", workspaceId: ws.id, schema: starterSchema() });
    const table = p.currentSchema.tables[0]!.name;
    const r = await commitChange(
      db,
      ana,
      p.id,
      { kind: "ops", ops: [{ op: "renameTable", table, to: "members" }] },
      { label: "Rename", source: "manual" },
    );
    expect(r.project.currentSchema.tables[0]!.name).toBe("members");
    expect(r.version?.module).toBe("database");
  });
});
