import { authed, route } from "@/server/api";
import { json } from "@/server/http";
import { sharedDeleteComment } from "@/server/projects/sharing";

/** DELETE /api/share/:token/comments/:commentId — signed-in authors remove their own comment. */
export const DELETE = route<{ token: string; commentId: string }>(async (req, { token, commentId }) => {
  const { user, db } = await authed(req);
  await sharedDeleteComment(db, token, user, commentId);
  return json({ ok: true });
});
