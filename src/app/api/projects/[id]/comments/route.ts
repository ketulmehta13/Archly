import { authed, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { commentBodySchema } from "@/server/projects/comment-input";
import { ownerAddComment, ownerComments } from "@/server/projects/sharing";

/**
 * GET  /api/projects/:id/comments — every comment on the project (owner only).
 * POST — { target, body } → the new comment, authored by the owner.
 */

type P = { id: string };

export const GET = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  return json({ comments: await ownerComments(db, user, id) });
});

export const POST = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const { target, body } = await readJson(req, commentBodySchema, 8_000);
  return json({ comment: await ownerAddComment(db, user, id, { target, body }) }, { status: 201 });
});
