import { z } from "zod";
import { dialectSchema, schemaSchema } from "@/core/schema/zod";
import { buildTemplate, findTemplate } from "@/core/templates";
import { authed, positionsSchema, route } from "@/server/api";
import { HttpError, json, readJson } from "@/server/http";
import { createProject, listProjects, toProjectDTO } from "@/server/projects/service";

/** GET /api/projects — your projects. POST — create one (blank, from a schema, or from a template id). */

export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  return json({ projects: await listProjects(db, user.id) });
});

const createSchema = z.strictObject({
  name: z.string().max(200).default("Untitled schema"),
  dialect: dialectSchema.optional(),
  schema: schemaSchema.optional(),
  positions: positionsSchema.optional(),
  template: z.string().max(40).optional(),
});

export const POST = route(async (req) => {
  const { user, db } = await authed(req);
  const { template, ...body } = await readJson(req, createSchema, 2_000_000);
  if (template === undefined) return json({ project: toProjectDTO(await createProject(db, user, body)) }, { status: 201 });

  const meta = findTemplate(template);
  if (!meta) throw new HttpError(400, `Unknown template "${template}".`);
  if (body.schema) throw new HttpError(400, "Send either a schema or a template, not both.");
  const project = await createProject(db, user, {
    name: body.name,
    schema: buildTemplate(meta.id, body.dialect ?? "postgres"),
    label: `Template: ${meta.name}`,
  });
  return json({ project: toProjectDTO(project) }, { status: 201 });
});
