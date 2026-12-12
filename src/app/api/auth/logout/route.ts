import { route } from "@/server/api";
import { clearedSessionHeaders, currentSessionId } from "@/server/auth";
import { getDb } from "@/server/db";
import { json } from "@/server/http";

/** POST /api/auth/logout — ends this browser's stored session and clears the cookie (and the pre-rename one). */
export const POST = route(async (req) => {
  const sid = currentSessionId(req);
  if (sid) {
    const db = await getDb();
    await db.sessions.update({ id: sid }, { revokedAt: Date.now() }).catch(() => null);
  }
  return json({ ok: true }, { headers: clearedSessionHeaders() });
});
