import { randomBytes } from "node:crypto";
import type { Dialect, Schema } from "@/core/schema/types";
import type { Positions } from "@/lib/graph";
import type { CommentRecord, Db, ProjectRecord, ShareRecord, UserRecord } from "@/server/db/types";
import { HttpError } from "@/server/http";
import { newId, ownedProject } from "./service";

/**
 * Share links and comments.
 *
 * - Only the owner creates, lists and revokes links (`ownedProject` on every path).
 * - A link is an unguessable 192-bit token with a role: "view" (read-only) or
 *   "comment" (read + add comments). Revoked or unknown tokens are a plain 404.
 * - Comments may be anchored to a table or column id that exists in the
 *   project's current schema. Share commenters give a display name; signed-in
 *   users comment under their account name.
 */

export type ShareRole = ShareRecord["role"];
const MAX_SHARES_PER_PROJECT = 20;
const MAX_COMMENTS_PER_PROJECT = 2000;

export interface ShareDTO {
  id: string;
  token: string;
  role: ShareRole;
  createdAt: number;
}

export interface CommentDTO {
  id: string;
  authorName: string;
  /** True when the requesting user wrote it (they may delete it). */
  mine: boolean;
  target: string | null;
  body: string;
  createdAt: number;
}

/** What a share link exposes: no owner, ids of other records or revision data. */
export interface SharedProjectDTO {
  name: string;
  dialect: Dialect;
  schema: Schema;
  positions: Positions;
  updatedAt: number;
}

const toShareDTO = (s: ShareRecord): ShareDTO => ({ id: s.id, token: s.token, role: s.role, createdAt: s.createdAt });

const toCommentDTO = (c: CommentRecord, viewerId: string | null, owner = false): CommentDTO => ({
  id: c.id,
  authorName: c.authorName,
  mine: owner || (viewerId !== null && c.authorId === viewerId),
  target: c.target,
  body: c.body,
  createdAt: c.createdAt,
});

export async function listShares(db: Db, userId: string, projectId: string): Promise<ShareDTO[]> {
  const project = await ownedProject(db, userId, projectId);
  const shares = await db.shares.find({ projectId: project.id, revokedAt: null }, { sort: { field: "createdAt", dir: 1 } });
  return shares.map(toShareDTO);
}

export async function createShare(db: Db, userId: string, projectId: string, role: ShareRole): Promise<ShareDTO> {
  const project = await ownedProject(db, userId, projectId);
  if ((await db.shares.count({ projectId: project.id, revokedAt: null })) >= MAX_SHARES_PER_PROJECT)
    throw new HttpError(400, `A project can have at most ${MAX_SHARES_PER_PROJECT} active links. Revoke one first.`);
  const share: ShareRecord = {
    id: newId("shr"),
    projectId: project.id,
    token: randomBytes(24).toString("base64url"),
    role,
    createdBy: userId,
    createdAt: Date.now(),
    revokedAt: null,
  };
  await db.shares.insert(share);
  return toShareDTO(share);
}

export async function revokeShare(db: Db, userId: string, projectId: string, shareId: string): Promise<void> {
  const project = await ownedProject(db, userId, projectId);
  const updated = await db.shares.update({ id: shareId, projectId: project.id, revokedAt: null }, { revokedAt: Date.now() });
  if (!updated) throw new HttpError(404, "Link not found.");
}

const TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** The project behind an active share token, or 404. */
async function resolveShare(db: Db, token: string): Promise<{ share: ShareRecord; project: ProjectRecord }> {
  if (!TOKEN.test(token)) throw new HttpError(404, "This link doesn't exist or was revoked.");
  const share = await db.shares.findOne({ token, revokedAt: null });
  const project = share && (await db.projects.findOne({ id: share.projectId }));
  if (!share || !project) throw new HttpError(404, "This link doesn't exist or was revoked.");
  // A suspended workspace's projects can't be opened, through a link either.
  const workspace = project.workspaceId ? await db.workspaces.findOne({ id: project.workspaceId }) : null;
  if (workspace?.status === "suspended") throw new HttpError(404, "This link doesn't exist or was revoked.");
  return { share, project };
}

const toSharedProject = (p: ProjectRecord): SharedProjectDTO => ({
  name: p.name,
  dialect: p.dialect,
  schema: p.currentSchema,
  positions: p.positions,
  updatedAt: p.updatedAt,
});

async function projectComments(db: Db, projectId: string): Promise<CommentRecord[]> {
  return db.comments.find({ projectId }, { sort: { field: "createdAt", dir: 1 }, limit: MAX_COMMENTS_PER_PROJECT });
}

function checkTarget(project: ProjectRecord, target: string | null) {
  if (target === null) return;
  const ok = project.currentSchema.tables.some((t) => t.id === target || t.columns.some((c) => c.id === target));
  if (!ok) throw new HttpError(400, "That table no longer exists.");
}

async function insertComment(
  db: Db,
  project: ProjectRecord,
  author: { id: string | null; name: string },
  input: { target: string | null; body: string },
): Promise<CommentRecord> {
  checkTarget(project, input.target);
  if ((await db.comments.count({ projectId: project.id })) >= MAX_COMMENTS_PER_PROJECT)
    throw new HttpError(400, "This project has too many comments.");
  const comment: CommentRecord = {
    id: newId("cmt"),
    projectId: project.id,
    authorId: author.id,
    authorName: author.name.trim().slice(0, 60) || "Guest",
    target: input.target,
    body: input.body.trim(),
    createdAt: Date.now(),
  };
  await db.comments.insert(comment);
  return comment;
}

/* ---- owner side ---- */

export async function ownerComments(db: Db, user: UserRecord, projectId: string): Promise<CommentDTO[]> {
  const project = await ownedProject(db, user.id, projectId);
  return (await projectComments(db, project.id)).map((c) => toCommentDTO(c, user.id, true));
}

export async function ownerAddComment(
  db: Db,
  user: UserRecord,
  projectId: string,
  input: { target: string | null; body: string },
): Promise<CommentDTO> {
  const project = await ownedProject(db, user.id, projectId);
  return toCommentDTO(await insertComment(db, project, { id: user.id, name: user.name }, input), user.id, true);
}

export async function ownerDeleteComment(db: Db, userId: string, projectId: string, commentId: string): Promise<void> {
  const project = await ownedProject(db, userId, projectId);
  if (!(await db.comments.deleteMany({ id: commentId, projectId: project.id })))
    throw new HttpError(404, "Comment not found.");
}

/* ---- share-link side ---- */

export async function sharedView(db: Db, token: string, viewer: UserRecord | null) {
  const { share, project } = await resolveShare(db, token);
  const comments = await projectComments(db, project.id);
  const owner = viewer?.id === project.ownerId;
  return {
    role: share.role,
    project: toSharedProject(project),
    comments: comments.map((c) => toCommentDTO(c, viewer?.id ?? null, owner)),
  };
}

export async function sharedAddComment(
  db: Db,
  token: string,
  viewer: UserRecord | null,
  input: { target: string | null; body: string; authorName?: string },
): Promise<CommentDTO> {
  const { share, project } = await resolveShare(db, token);
  if (share.role !== "comment") throw new HttpError(403, "This link is read-only.");
  const name = viewer?.name ?? input.authorName ?? "";
  if (!viewer && !name.trim()) throw new HttpError(400, "Add your name so the owner knows who commented.");
  const c = await insertComment(db, project, { id: viewer?.id ?? null, name }, input);
  return toCommentDTO(c, viewer?.id ?? null, viewer?.id === project.ownerId);
}

/** Signed-in commenters can delete their own comments through the link. */
export async function sharedDeleteComment(db: Db, token: string, viewer: UserRecord, commentId: string): Promise<void> {
  const { project } = await resolveShare(db, token);
  const c = await db.comments.findOne({ id: commentId, projectId: project.id });
  if (!c || (c.authorId !== viewer.id && project.ownerId !== viewer.id)) throw new HttpError(404, "Comment not found.");
  await db.comments.deleteMany({ id: c.id, projectId: project.id });
}
