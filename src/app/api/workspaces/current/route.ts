import { z } from "zod";
import { authed, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { workspaceCookie } from "@/server/workspaces/current";
import { requireWorkspace } from "@/server/workspaces/service";

/** POST /api/workspaces/current — { id }: switch to a workspace you belong to. */

const bodySchema = z.strictObject({ id: z.string().min(1).max(64) });

export const POST = route(async (req) => {
  const { user, db } = await authed(req);
  const { id } = await readJson(req, bodySchema, 2_000);
  await requireWorkspace(db, user.id, id, "view");
  const res = json({ ok: true });
  res.headers.append("Set-Cookie", workspaceCookie(id));
  return res;
});
