import { authed, route } from "@/server/api";
import { json } from "@/server/http";
import { duplicateProject, toProjectDTO } from "@/server/projects/service";

/** POST /api/projects/:id/duplicate — copies the working copy into a new project. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  return json({ project: toProjectDTO(await duplicateProject(db, user, id)) }, { status: 201 });
});
