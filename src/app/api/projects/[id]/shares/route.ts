import { z } from "zod";
import { authed, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { createShare, listShares } from "@/server/projects/sharing";

/**
 * GET  /api/projects/:id/shares — active share links (owner only).
 * POST — { role: "view" | "comment" } → a new link.
 */

type P = { id: string };

export const GET = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  return json({ shares: await listShares(db, user.id, id) });
});

const bodySchema = z.strictObject({ role: z.enum(["view", "comment"]) });

export const POST = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const { role } = await readJson(req, bodySchema, 1_000);
  return json({ share: await createShare(db, user.id, id, role) }, { status: 201 });
});
