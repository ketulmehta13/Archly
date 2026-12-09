import { authed, route } from "@/server/api";
import { json } from "@/server/http";
import { listVersions, toVersionDTO } from "@/server/projects/service";

/** GET /api/projects/:id/versions — the latest 100 versions, oldest first. */
export const GET = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  return json({ versions: (await listVersions(db, user.id, id)).map(toVersionDTO) });
});
