import { z } from "zod";
import { authed, revisionField, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { redo, toProjectDTO } from "@/server/projects/service";

/** POST /api/projects/:id/redo — re-applies the most recently undone version. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const { revision } = await readJson(req, z.strictObject({ revision: revisionField }), 1024);
  return json({ project: toProjectDTO(await redo(db, user.id, id, revision)) });
});
