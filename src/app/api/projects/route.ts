import { z } from "zod";
import { dialectSchema, schemaSchema } from "@/core/schema/zod";
import { authed, positionsSchema, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { createProject, listProjects, toProjectDTO } from "@/server/projects/service";

/** GET /api/projects — your projects. POST — create one (optionally from a schema). */

export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  return json({ projects: await listProjects(db, user.id) });
});

const createSchema = z.strictObject({
  name: z.string().max(200).default("Untitled schema"),
  dialect: dialectSchema.optional(),
  schema: schemaSchema.optional(),
  positions: positionsSchema.optional(),
});

export const POST = route(async (req) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, createSchema, 2_000_000);
  const project = await createProject(db, user, body);
  return json({ project: toProjectDTO(project) }, { status: 201 });
});
