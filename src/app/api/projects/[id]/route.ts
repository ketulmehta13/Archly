import { z } from "zod";
import { schemaSchema } from "@/core/schema/zod";
import { authed, positionsSchema, revisionField, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { deleteProject, ownedProject, toProjectDTO, updateProject } from "@/server/projects/service";

/**
 * GET    /api/projects/:id — the project (working copy, positions, revision).
 * PATCH  — autosave { name?, schema?, positions?, revision? } (no version is created).
 * DELETE — the project and everything that belongs to it.
 */

type P = { id: string };

export const GET = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  return json({ project: toProjectDTO(await ownedProject(db, user.id, id)) });
});

const patchSchema = z.strictObject({
  name: z.string().max(200).optional(),
  schema: schemaSchema.optional(),
  positions: positionsSchema.optional(),
  revision: revisionField,
});

export const PATCH = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, patchSchema, 2_000_000);
  return json({ project: toProjectDTO(await updateProject(db, user.id, id, body)) });
});

export const DELETE = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  await deleteProject(db, user.id, id);
  return json({ ok: true });
});
