import { authed, route } from "@/server/api";
import { json } from "@/server/http";
import { clearMessages, listMessages, toMessageDTO } from "@/server/projects/service";

/** GET /api/projects/:id/messages — the AI chat (latest 100). DELETE — clears it. */

type P = { id: string };

export const GET = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  return json({ messages: (await listMessages(db, user.id, id)).map(toMessageDTO) });
});

export const DELETE = route<P>(async (req, { id }) => {
  const { user, db } = await authed(req);
  await clearMessages(db, user.id, id);
  return json({ ok: true });
});
