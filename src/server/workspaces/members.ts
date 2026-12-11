import { createHash, randomBytes } from "node:crypto";
import { audit } from "@/server/admin/audit";
import { assertFlag } from "@/server/admin/settings";
import { assertMemberQuota } from "@/server/billing/service";
import { DuplicateKeyError } from "@/server/db/types";
import type { Db, InviteRecord, UserRecord, WorkspaceRole } from "@/server/db/types";
import { appBaseUrl, emailEnabled, sendEmail } from "@/server/email";
import { HttpError } from "@/server/http";
import { addMember, requireWorkspace, roleIn } from "./service";

/**
 * Workspace members and invitations. Only the owner manages people; anyone
 * in the workspace can see who else is in it. An invite is a link with a
 * one-time secret (only its SHA-256 is stored) for one email address, valid
 * for 7 days; open invites count toward the plan's member limit.
 */

export const INVITE_TTL_MS = 7 * 24 * 60 * 60_000;
const digest = (secret: string) => createHash("sha256").update(secret).digest("base64url");
const iid = () => `inv_${randomBytes(12).toString("base64url")}`;

export interface MemberDTO {
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: number;
}

export interface InviteDTO {
  id: string;
  email: string;
  role: InviteRecord["role"];
  expiresAt: number;
  createdAt: number;
}

const toInviteDTO = (i: InviteRecord): InviteDTO => ({
  id: i.id,
  email: i.email,
  role: i.role,
  expiresAt: i.expiresAt,
  createdAt: i.createdAt,
});

const openInvites = async (db: Db, workspaceId: string) =>
  (await db.invites.find({ workspaceId })).filter((i) => !i.acceptedAt && i.expiresAt > Date.now());

export async function listMembers(
  db: Db,
  user: UserRecord,
  workspaceId: string,
): Promise<{ members: MemberDTO[]; invites: InviteDTO[]; role: WorkspaceRole }> {
  const { role } = await requireWorkspace(db, user.id, workspaceId, "view");
  const rows = await db.members.find({ workspaceId });
  const members: MemberDTO[] = [];
  for (const m of rows) {
    const u = await db.users.findOne({ id: m.userId });
    if (u) members.push({ userId: u.id, name: u.name, email: u.email, role: m.role, joinedAt: m.createdAt });
  }
  const order = { owner: 0, editor: 1, viewer: 2 } as const;
  members.sort((a, b) => order[a.role] - order[b.role] || a.joinedAt - b.joinedAt);
  const invites = role === "owner" ? (await openInvites(db, workspaceId)).map(toInviteDTO) : [];
  return { members, invites, role };
}

export async function inviteMember(
  db: Db,
  user: UserRecord,
  workspaceId: string,
  input: { email: string; role: InviteRecord["role"] },
  req: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<{ invite: InviteDTO; sent: boolean; devUrl?: string }> {
  const { workspace } = await requireWorkspace(db, user.id, workspaceId, "manage");
  await assertFlag(db, "invites");
  const email = input.email.trim().toLowerCase();
  const existing = await db.users.findOne({ email });
  if (existing && (await roleIn(db, existing.id, workspaceId))) throw new HttpError(409, `${email} is already in this workspace.`);
  // A new invite to the same address replaces the old one (and doesn't count twice).
  for (const old of await db.invites.find({ workspaceId, email })) if (!old.acceptedAt) await db.invites.deleteMany({ id: old.id });
  await assertMemberQuota(db, workspace, 1);

  const secret = randomBytes(32).toString("base64url");
  const now = Date.now();
  const invite: InviteRecord = {
    id: iid(),
    workspaceId,
    email,
    role: input.role,
    tokenHash: digest(secret),
    invitedBy: user.id,
    expiresAt: now + INVITE_TTL_MS,
    acceptedAt: null,
    createdAt: now,
  };
  await db.invites.insert(invite);
  await audit(db, user, "member.invited", `workspace:${workspaceId}`, `${email} as ${input.role}`);

  const url = `${appBaseUrl(req, env)}/invite/${encodeURIComponent(secret)}`;
  const { sent } = await sendEmail(
    {
      to: email,
      subject: `${user.name} invited you to "${workspace.name}" on Archly`,
      text: `${user.name} (${user.email}) invited you to join the workspace "${workspace.name}" on Archly as ${input.role === "editor" ? "an editor" : "a viewer"}.\n\nAccept the invitation:\n${url}\n\nSign in (or create an account) with ${email} to accept. The link expires in 7 days.`,
    },
    env,
  );
  const devUrl = !emailEnabled(env) && env.NODE_ENV !== "production" ? url : undefined;
  return { invite: toInviteDTO(invite), sent, ...(devUrl ? { devUrl } : {}) };
}

export async function revokeInvite(db: Db, user: UserRecord, workspaceId: string, inviteId: string): Promise<void> {
  await requireWorkspace(db, user.id, workspaceId, "manage");
  const invite = await db.invites.findOne({ id: inviteId, workspaceId });
  if (!invite || invite.acceptedAt) throw new HttpError(404, "Invite not found.");
  await db.invites.deleteMany({ id: inviteId });
  await audit(db, user, "member.invite_revoked", `workspace:${workspaceId}`, invite.email);
}

export interface InviteInfo {
  workspaceName: string;
  inviterName: string;
  email: string;
  role: InviteRecord["role"];
  status: "open" | "expired" | "accepted";
}

async function findInvite(db: Db, secret: string): Promise<InviteRecord | null> {
  if (!secret || secret.length > 200) return null;
  return db.invites.findOne({ tokenHash: digest(secret) });
}

export async function inviteInfo(db: Db, secret: string): Promise<InviteInfo> {
  const invite = await findInvite(db, secret);
  const workspace = invite ? await db.workspaces.findOne({ id: invite.workspaceId }) : null;
  if (!invite || !workspace) throw new HttpError(404, "This invitation doesn't exist or was withdrawn.");
  const inviter = await db.users.findOne({ id: invite.invitedBy });
  return {
    workspaceName: workspace.name,
    inviterName: inviter?.name ?? "Someone",
    email: invite.email,
    role: invite.role,
    status: invite.acceptedAt ? "accepted" : invite.expiresAt <= Date.now() ? "expired" : "open",
  };
}

/** Joins the workspace. The signed-in account must use the invited email address. */
export async function acceptInvite(db: Db, user: UserRecord, secret: string): Promise<{ workspaceId: string }> {
  const invite = await findInvite(db, secret);
  const workspace = invite ? await db.workspaces.findOne({ id: invite.workspaceId }) : null;
  if (!invite || !workspace) throw new HttpError(404, "This invitation doesn't exist or was withdrawn.");
  if (invite.acceptedAt) throw new HttpError(409, "This invitation was already used.");
  if (invite.expiresAt <= Date.now()) throw new HttpError(410, "This invitation has expired. Ask for a new one.");
  if (invite.email !== user.email.toLowerCase())
    throw new HttpError(403, `This invitation is for ${invite.email}. Sign in with that address to accept it.`);
  if (!(await roleIn(db, user.id, workspace.id))) {
    // The invite already counts toward the limit, so accepting it adds no one new.
    await assertMemberQuota(db, workspace, 0);
    try {
      await addMember(db, workspace.id, user.id, invite.role);
    } catch (e) {
      if (!(e instanceof DuplicateKeyError)) throw e;
    }
  }
  await db.invites.update({ id: invite.id }, { acceptedAt: Date.now() });
  await audit(db, user, "member.joined", `workspace:${workspace.id}`, `as ${invite.role}`);
  return { workspaceId: workspace.id };
}

export async function changeMemberRole(
  db: Db,
  user: UserRecord,
  workspaceId: string,
  memberId: string,
  role: Exclude<WorkspaceRole, "owner">,
): Promise<void> {
  await requireWorkspace(db, user.id, workspaceId, "manage");
  const member = await db.members.findOne({ workspaceId, userId: memberId });
  if (!member) throw new HttpError(404, "Member not found.");
  if (member.role === "owner") throw new HttpError(400, "Transfer ownership to change the owner's role.");
  await db.members.update({ id: member.id }, { role });
  await audit(db, user, "member.role", `workspace:${workspaceId}`, `${memberId} → ${role}`);
}

/** The owner removes someone, or a member leaves. The owner can't leave without transferring first. */
export async function removeMember(db: Db, user: UserRecord, workspaceId: string, memberId: string): Promise<void> {
  const self = memberId === user.id;
  await requireWorkspace(db, user.id, workspaceId, self ? "view" : "manage");
  const member = await db.members.findOne({ workspaceId, userId: memberId });
  if (!member) throw new HttpError(404, "Member not found.");
  if (member.role === "owner")
    throw new HttpError(400, self ? "Transfer ownership before leaving your workspace." : "The owner can't be removed.");
  await db.members.deleteMany({ id: member.id });
  await audit(db, user, self ? "member.left" : "member.removed", `workspace:${workspaceId}`, memberId);
}

/** Hands a team workspace to another member; the old owner stays on as an editor. */
export async function transferOwnership(db: Db, user: UserRecord, workspaceId: string, toUserId: string): Promise<void> {
  const { workspace } = await requireWorkspace(db, user.id, workspaceId, "manage");
  if (workspace.personal)
    throw new HttpError(400, "A personal workspace can't be transferred. Move projects to a team workspace instead.");
  if (toUserId === user.id) throw new HttpError(400, "You already own this workspace.");
  const target = await db.members.findOne({ workspaceId, userId: toUserId });
  if (!target) throw new HttpError(404, "Only a current member can become the owner.");
  const mine = await db.members.findOne({ workspaceId, userId: user.id });
  await db.members.update({ id: target.id }, { role: "owner" });
  if (mine) await db.members.update({ id: mine.id }, { role: "editor" });
  await db.workspaces.update({ id: workspaceId }, { ownerId: toUserId, updatedAt: Date.now() });
  await audit(db, user, "workspace.transferred", `workspace:${workspaceId}`, `to ${toUserId}`);
}
