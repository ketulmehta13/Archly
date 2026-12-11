import { z } from "zod";
import { authed, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { requestWorkspace, workspaceCookie } from "@/server/workspaces/current";
import { createWorkspace, listWorkspaces } from "@/server/workspaces/service";

/**
 * GET /api/workspaces — workspaces you belong to, and the current one.
 * POST — create a workspace you own ({ name }); it becomes the current one.
 */

export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  const [workspaces, current] = await Promise.all([listWorkspaces(db, user), requestWorkspace(req, db, user)]);
  return json({ workspaces, current: current.workspace.id });
});

const createSchema = z.strictObject({ name: z.string().trim().min(1, "Give the workspace a name.").max(60) });

export const POST = route(async (req) => {
  const { user, db } = await authed(req);
  const { name } = await readJson(req, createSchema, 4_000);
  const workspace = await createWorkspace(db, user, name);
  const res = json({ workspace }, { status: 201 });
  res.headers.append("Set-Cookie", workspaceCookie(workspace.id));
  return res;
});
