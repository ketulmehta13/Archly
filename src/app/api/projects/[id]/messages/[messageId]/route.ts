import { z } from "zod";
import { authed, route } from "@/server/api";
import { json, readJson } from "@/server/http";
import { setMessageStatus, toMessageDTO } from "@/server/projects/service";

/** PATCH /api/projects/:id/messages/:messageId — { status: "discarded" } for a draft. */

const bodySchema = z.strictObject({ status: z.enum(["discarded"]) });

export const PATCH = route<{ id: string; messageId: string }>(async (req, { id, messageId }) => {
  const { user, db } = await authed(req);
  const { status } = await readJson(req, bodySchema, 1024);
  return json({ message: toMessageDTO(await setMessageStatus(db, user.id, id, messageId, status)) });
});
