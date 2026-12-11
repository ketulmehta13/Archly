import { z } from "zod";
import { dialectSchema, schemaSchema } from "@/core/schema/zod";
import { buildTemplate, findTemplate } from "@/core/templates";
import { authed, positionsSchema, route } from "@/server/api";
import { HttpError, json, readJson } from "@/server/http";
import { specExtrasSchema } from "@/core/spec/types";
import { createProject, listProjects, toProjectDTO } from "@/server/projects/service";
import { requestWorkspace } from "@/server/workspaces/current";

/**
 * GET /api/projects — projects in your current workspace.
 * POST — create one there (blank, from a schema, or from a template id).
 */

export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  const { workspace } = await requestWorkspace(req, db, user);
  return json({ projects: await listProjects(db, user.id, workspace.id), workspaceId: workspace.id });
});

const createSchema = z.strictObject({
  name: z.string().max(200).default("Untitled schema"),
  dialect: dialectSchema.optional(),
  schema: schemaSchema.optional(),
  spec: specExtrasSchema.optional(),
  positions: positionsSchema.optional(),
  template: z.string().max(40).optional(),
});

export const POST = route(async (req) => {
  const { user, db } = await authed(req);
  const { template, ...body } = await readJson(req, createSchema, 2_000_000);
  const { workspace, role } = await requestWorkspace(req, db, user);
  if (template === undefined)
    return json(
      { project: toProjectDTO(await createProject(db, user, { ...body, workspaceId: workspace.id }), role) },
      { status: 201 },
    );

  const meta = findTemplate(template);
  if (!meta) throw new HttpError(400, `Unknown template "${template}".`);
  if (body.schema) throw new HttpError(400, "Send either a schema or a template, not both.");
  const project = await createProject(db, user, {
    name: body.name,
    workspaceId: workspace.id,
    schema: buildTemplate(meta.id, body.dialect ?? "postgres"),
    label: `Template: ${meta.name}`,
  });
  return json({ project: toProjectDTO(project, role) }, { status: 201 });
});
