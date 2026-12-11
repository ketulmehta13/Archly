import { z } from "zod";
import { authed, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { renameWorkspace } from "@/server/workspaces/service";

/** PATCH /api/workspaces/:id — { name }: rename (workspace owner only). */

const bodySchema = z.strictObject({ name: z.string().trim().min(1, "Give the workspace a name.").max(60) });

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const { name } = await readJson(req, bodySchema, 4_000);
  return json({ workspace: await renameWorkspace(db, user.id, id, name) });
});
