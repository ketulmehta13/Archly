import { authed, route } from "@/server/api";
import { json } from "@/server/http";
import { revokeShare } from "@/server/projects/sharing";

/** DELETE /api/projects/:id/shares/:shareId — revoke a link (owner only). */
export const DELETE = route<{ id: string; shareId: string }>(async (req, { id, shareId }) => {
  const { user, db } = await authed(req);
  await revokeShare(db, user.id, id, shareId);
  return json({ ok: true });
});
