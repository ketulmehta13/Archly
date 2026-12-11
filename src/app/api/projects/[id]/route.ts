import { z } from "zod";
import { schemaSchema } from "@/core/schema/zod";
import { specExtrasSchema } from "@/core/spec/types";
import { authed, positionsSchema, revisionField, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { deleteProject, toProjectDTO, updateProject, viewableProject } from "@/server/projects/service";
import { projectAccess } from "@/server/workspaces/service";

/**
 * GET    /api/projects/:id — the project (working copy, positions, revision).
 * PATCH  — autosave { name?, schema?, spec?, positions?, revision? } (no version is created).
 * DELETE — the project and everything that belongs to it.
 */

type P = { id: string };

export const GET = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const { project, role } = await viewableProject(db, user.id, id);
  return json({ project: toProjectDTO(project, role) });
});

const patchSchema = z.strictObject({
  name: z.string().max(200).optional(),
  schema: schemaSchema.optional(),
  spec: specExtrasSchema.optional(),
  positions: positionsSchema.optional(),
  revision: revisionField,
});

export const PATCH = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, patchSchema, 2_000_000);
  const { role } = await projectAccess(db, user.id, id, "edit");
  return json({ project: toProjectDTO(await updateProject(db, user.id, id, body), role) });
});

export const DELETE = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  await deleteProject(db, user.id, id);
  return json({ ok: true });
});
