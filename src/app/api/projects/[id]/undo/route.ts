import { z } from "zod";
import { authed, revisionField, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { toProjectDTO, undo } from "@/server/projects/service";

/** POST /api/projects/:id/undo — discards unsaved edits, else steps back to the parent version. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const { revision } = await readJson(req, z.strictObject({ revision: revisionField }), 1024);
  return json({ project: toProjectDTO(await undo(db, user.id, id, revision)) });
});
