import { z } from "zod";
import { authed, revisionField, route } from "@/server/api";
import { HttpError, json, readJson } from "@/server/http";
import { restoreVersion, toProjectDTO, toVersionDTO } from "@/server/projects/service";

/** POST /api/projects/:id/versions/:n/restore — { revision? } → records the restore as a new version. */

const bodySchema = z.strictObject({ revision: revisionField });

export const POST = route<{ id: string; n: string }>(async (req, { id, n }) => {
  const num = Number(n);
  if (!Number.isInteger(num) || num < 1) throw new HttpError(400, "Invalid version number.");
  const { user, db } = await authed(req);
  const body = await readJson(req, bodySchema, 1024);
  const r = await restoreVersion(db, user, id, num, body.revision);
  return json({ project: toProjectDTO(r.project), version: toVersionDTO(r.version) });
});
