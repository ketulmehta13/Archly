import { randomBytes } from "node:crypto";
import type { Db, MemberRecord, ProjectRecord, UserRecord, WorkspaceRecord, WorkspaceRole } from "@/server/db/types";
import { HttpError } from "@/server/http";

/**
 * Workspaces. Every project belongs to one; every user has a personal
 * workspace (created on first use) and may own or join others. Access is
 * always resolved here, on the server:
 *
 *   viewer → read projects
 *   editor → read and change projects, share, comment
 *   owner  → everything, plus members, settings, plan and deletion
 *
 * A project you cannot see is indistinguishable from one that doesn't exist
 * (404), so ids cannot be probed. Projects saved before workspaces existed
 * have no workspaceId; they move into their owner's personal workspace the
 * first time the owner is seen.
 */

const wid = (prefix: string) => `${prefix}_${randomBytes(12).toString("base64url")}`;

export type Need = "view" | "edit" | "manage";
const RANK: Record<WorkspaceRole, number> = { viewer: 0, editor: 1, owner: 2 };
const NEED: Record<Need, number> = { view: 0, edit: 1, manage: 2 };

export const can = (role: WorkspaceRole | null | undefined, need: Need) => role != null && RANK[role] >= NEED[need];

export interface WorkspaceDTO {
  id: string;
  name: string;
  personal: boolean;
  role: WorkspaceRole;
  createdAt: number;
}

const toWorkspaceDTO = (w: WorkspaceRecord, role: WorkspaceRole): WorkspaceDTO => ({
  id: w.id,
  name: w.name,
  personal: w.personal,
  role,
  createdAt: w.createdAt,
});

const MAX_WORKSPACES_PER_USER = 20;

const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, 60);

export async function addMember(db: Db, workspaceId: string, userId: string, role: WorkspaceRole): Promise<MemberRecord> {
  const m: MemberRecord = { id: wid("mem"), workspaceId, userId, role, createdAt: Date.now() };
  await db.members.insert(m);
  return m;
}

/** The user's personal workspace, created (and legacy projects moved into it) on first call. */
export async function ensurePersonalWorkspace(db: Db, user: Pick<UserRecord, "id" | "name">): Promise<WorkspaceRecord> {
  const owned = await db.workspaces.find({ ownerId: user.id, personal: true }, { limit: 1 });
  if (owned[0]) return owned[0];
  const now = Date.now();
  const first = user.name.trim().split(/\s+/)[0] || "My";
  const ws: WorkspaceRecord = {
    id: wid("wsp"),
    name: cleanName(`${first}'s workspace`) || "My workspace",
    ownerId: user.id,
    personal: true,
    createdAt: now,
    updatedAt: now,
  };
  await db.workspaces.insert(ws);
  await addMember(db, ws.id, user.id, "owner");
  // Projects created before workspaces existed belong to their owner's personal workspace.
  const legacy = (await db.projects.find({ ownerId: user.id })).filter((p) => !p.workspaceId);
  for (const p of legacy) await db.projects.update({ id: p.id }, { workspaceId: ws.id });
  return ws;
}

export async function roleIn(db: Db, userId: string, workspaceId: string): Promise<WorkspaceRole | null> {
  return (await db.members.findOne({ workspaceId, userId }))?.role ?? null;
}

export async function listWorkspaces(db: Db, user: Pick<UserRecord, "id" | "name">): Promise<WorkspaceDTO[]> {
  await ensurePersonalWorkspace(db, user);
  const memberships = await db.members.find({ userId: user.id });
  const out: WorkspaceDTO[] = [];
  for (const m of memberships) {
    const w = await db.workspaces.findOne({ id: m.workspaceId });
    if (w) out.push(toWorkspaceDTO(w, m.role));
  }
  return out.sort((a, b) => Number(b.personal) - Number(a.personal) || a.createdAt - b.createdAt);
}

/** The workspace a request works in: the requested one if the user is a member, else their personal one. */
export async function resolveWorkspace(
  db: Db,
  user: Pick<UserRecord, "id" | "name">,
  requestedId?: string | null,
): Promise<{ workspace: WorkspaceRecord; role: WorkspaceRole }> {
  if (requestedId) {
    const role = await roleIn(db, user.id, requestedId);
    const w = role ? await db.workspaces.findOne({ id: requestedId }) : null;
    if (w && role) return { workspace: w, role };
  }
  const personal = await ensurePersonalWorkspace(db, user);
  return { workspace: personal, role: (await roleIn(db, user.id, personal.id)) ?? "owner" };
}

const suspendedError = () =>
  new HttpError(403, "This workspace is suspended, so its projects can't be opened or changed. Contact support for help.", {
    code: "workspace_suspended",
  });

/** Throws when an admin has suspended the workspace (Admin → Workspaces). */
export async function assertNotSuspended(db: Db, workspaceId: string): Promise<void> {
  if ((await db.workspaces.findOne({ id: workspaceId }))?.status === "suspended") throw suspendedError();
}

/** Throws unless the user has `need` in the workspace. Non-members get a 404. Changes are refused while it is suspended. */
export async function requireWorkspace(
  db: Db,
  userId: string,
  workspaceId: string,
  need: Need,
): Promise<{ workspace: WorkspaceRecord; role: WorkspaceRole }> {
  const role = await roleIn(db, userId, workspaceId);
  const workspace = role ? await db.workspaces.findOne({ id: workspaceId }) : null;
  if (!workspace || !role) throw new HttpError(404, "Workspace not found.");
  if (need !== "view" && workspace.status === "suspended") throw suspendedError();
  if (!can(role, need))
    throw new HttpError(
      403,
      need === "manage" ? "Only the workspace owner can do that." : "You have view-only access to this workspace.",
    );
  return { workspace, role };
}

export async function createWorkspace(db: Db, user: UserRecord, name: string): Promise<WorkspaceDTO> {
  const clean = cleanName(name);
  if (!clean) throw new HttpError(400, "Give the workspace a name.");
  const owned = await db.workspaces.count({ ownerId: user.id });
  if (owned >= MAX_WORKSPACES_PER_USER)
    throw new HttpError(403, `You can own at most ${MAX_WORKSPACES_PER_USER} workspaces.`);
  const now = Date.now();
  const ws: WorkspaceRecord = { id: wid("wsp"), name: clean, ownerId: user.id, personal: false, createdAt: now, updatedAt: now };
  await db.workspaces.insert(ws);
  await addMember(db, ws.id, user.id, "owner");
  return toWorkspaceDTO(ws, "owner");
}

export async function renameWorkspace(db: Db, userId: string, workspaceId: string, name: string): Promise<WorkspaceDTO> {
  const { workspace, role } = await requireWorkspace(db, userId, workspaceId, "manage");
  const clean = cleanName(name);
  if (!clean) throw new HttpError(400, "Give the workspace a name.");
  const next = await db.workspaces.update({ id: workspace.id }, { name: clean, updatedAt: Date.now() });
  return toWorkspaceDTO(next ?? workspace, role);
}

/**
 * The project and the caller's role in its workspace, or 404. Legacy projects
 * (no workspaceId) are adopted into the owner's personal workspace here.
 */
export async function projectAccess(
  db: Db,
  userId: string,
  projectId: string,
  need: Need,
): Promise<{ project: ProjectRecord; role: WorkspaceRole }> {
  let project = await db.projects.findOne({ id: projectId });
  if (!project) throw new HttpError(404, "Project not found.");
  if (!project.workspaceId) {
    if (project.ownerId !== userId) throw new HttpError(404, "Project not found.");
    const user = await db.users.findOne({ id: userId });
    const personal = await ensurePersonalWorkspace(db, { id: userId, name: user?.name ?? "" });
    project = (await db.projects.update({ id: project.id }, { workspaceId: personal.id })) ?? project;
  }
  const role = await roleIn(db, userId, project.workspaceId!);
  if (!role) throw new HttpError(404, "Project not found.");
  await assertNotSuspended(db, project.workspaceId!);
  if (!can(role, need)) throw new HttpError(403, "You have view-only access to this project.");
  return { project, role };
}
