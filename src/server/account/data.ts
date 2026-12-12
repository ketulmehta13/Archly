import { audit } from "@/server/admin/audit";
import { verifyPassword } from "@/server/auth/password";
import type { Db, UserRecord } from "@/server/db/types";
import { HttpError } from "@/server/http";

/**
 * "Download my data" and "Delete account" (Settings → Security).
 *
 * The export is everything stored about the person: profile, workspaces they
 * own and belong to, the projects in workspaces they own (with versions and AI
 * conversations), their comments elsewhere, support requests, usage, sessions,
 * feedback and template submissions. Secrets (password hash, token hashes)
 * are never included.
 */

export interface AccountExport {
  exportedAt: string;
  format: "archly-account-export@1";
  account: Omit<UserRecord, "passwordHash">;
  workspaces: unknown[];
  memberships: unknown[];
  projects: unknown[];
  comments: unknown[];
  tickets: unknown[];
  usage: unknown[];
  sessions: unknown[];
  feedback: unknown[];
  templateSubmissions: unknown[];
}

export async function exportAccount(db: Db, user: UserRecord, now = Date.now()): Promise<AccountExport> {
  const { passwordHash: _secret, ...account } = user;
  void _secret;
  const owned = await db.workspaces.find({ ownerId: user.id });
  const memberships = await db.members.find({ userId: user.id });
  const projects = [];
  for (const w of owned)
    for (const p of await db.projects.find({ workspaceId: w.id })) {
      projects.push({
        ...p,
        versions: await db.versions.find({ projectId: p.id }, { sort: { field: "n", dir: 1 } }),
        messages: await db.messages.find({ projectId: p.id }, { sort: { field: "createdAt", dir: 1 } }),
        comments: await db.comments.find({ projectId: p.id }),
        shares: (await db.shares.find({ projectId: p.id })).map(({ token: _t, ...s }) => (void _t, s)),
      });
    }
  return {
    exportedAt: new Date(now).toISOString(),
    format: "archly-account-export@1",
    account,
    workspaces: owned,
    memberships,
    projects,
    comments: await db.comments.find({ authorId: user.id }),
    tickets: await db.tickets.find({ userId: user.id }),
    usage: await db.usage.find({ userId: user.id }),
    sessions: (await db.sessions.find({ userId: user.id })).map(({ id: _id, ...s }) => (void _id, s)),
    feedback: await db.feedback.find({ userId: user.id }),
    templateSubmissions: await db.submissions.find({ userId: user.id }),
  };
}

/** Deletes a project and everything hanging off it. */
async function deleteProjectData(db: Db, projectId: string) {
  await db.versions.deleteMany({ projectId });
  await db.messages.deleteMany({ projectId });
  await db.shares.deleteMany({ projectId });
  await db.comments.deleteMany({ projectId });
  await db.projects.deleteMany({ id: projectId });
}

/**
 * Permanently deletes the account after re-checking the email and password.
 * Refused while the person owns a workspace other people still belong to:
 * the team's work must be handed over (or the members removed) first.
 */
export async function deleteAccount(db: Db, user: UserRecord, confirm: { email: string; password: string }): Promise<void> {
  if (confirm.email.trim().toLowerCase() !== user.email.toLowerCase())
    throw new HttpError(400, "Type the email address of this account to confirm.");
  if (!(await verifyPassword(confirm.password, user.passwordHash))) throw new HttpError(400, "That password is incorrect.");

  const owned = await db.workspaces.find({ ownerId: user.id });
  for (const w of owned) {
    const others = (await db.members.find({ workspaceId: w.id })).filter((m) => m.userId !== user.id);
    if (others.length)
      throw new HttpError(
        409,
        `You own "${w.name}", which has ${others.length} other member${others.length === 1 ? "" : "s"}. Transfer ownership or remove them in Settings → Members first.`,
      );
  }

  let projects = 0;
  for (const w of owned) {
    for (const p of await db.projects.find({ workspaceId: w.id })) {
      await deleteProjectData(db, p.id);
      projects++;
    }
    await db.invites.deleteMany({ workspaceId: w.id });
    await db.upgrades.deleteMany({ workspaceId: w.id });
    await db.members.deleteMany({ workspaceId: w.id });
    await db.workspaces.deleteMany({ id: w.id });
  }
  // Projects they created in other people's workspaces stay with that team.
  for (const p of await db.projects.find({ ownerId: user.id })) {
    const ws = p.workspaceId ? await db.workspaces.findOne({ id: p.workspaceId }) : null;
    if (ws) await db.projects.update({ id: p.id }, { ownerId: ws.ownerId });
    else await deleteProjectData(db, p.id);
  }
  // Their comments on other teams' projects stay, without the link to the account.
  for (const c of await db.comments.find({ authorId: user.id })) await db.comments.update({ id: c.id }, { authorId: null });

  await db.members.deleteMany({ userId: user.id });
  await db.tokens.deleteMany({ userId: user.id });
  await db.sessions.deleteMany({ userId: user.id });
  await db.usage.deleteMany({ userId: user.id });
  await db.tickets.deleteMany({ userId: user.id });
  await db.feedback.deleteMany({ userId: user.id });
  await db.submissions.deleteMany({ userId: user.id, status: "pending" });
  await audit(db, user, "account.deleted", `user:${user.id}`, `${owned.length} workspace(s), ${projects} project(s)`);
  await db.users.deleteMany({ id: user.id });
}
