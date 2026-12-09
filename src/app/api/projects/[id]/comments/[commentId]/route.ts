import { authed, route } from "@/server/api";
import { json } from "@/server/http";
import { ownerDeleteComment } from "@/server/projects/sharing";

/** DELETE /api/projects/:id/comments/:commentId — owner removes any comment. */
export const DELETE = route<{ id: string; commentId: string }>(async (req, { id, commentId }) => {
  const { user, db } = await authed(req);
  await ownerDeleteComment(db, user.id, id, commentId);
  return json({ ok: true });
});
