import { authed, route } from "@/server/api";
import { currentSessionId, listSessions, revokeOtherSessions, revokeSession } from "@/server/auth";
import { HttpError, json } from "@/server/http";

/**
 * The signed-in browsers of this account.
 *   GET    → { sessions }   (newest activity first; `current` marks this browser)
 *   DELETE ?id=<session>    signs that browser out
 *   DELETE ?others=1        "log out other devices": every browser but this one
 */

export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  return json({ sessions: await listSessions(db, user, currentSessionId(req)) });
});

export const DELETE = route(async (req) => {
  const { user, db } = await authed(req);
  const params = new URL(req.url).searchParams;
  const current = currentSessionId(req);
  if (params.get("others")) {
    const ended = await revokeOtherSessions(db, user, current);
    return json({ ended, sessions: await listSessions(db, user, current) });
  }
  const id = params.get("id")?.slice(0, 64);
  if (!id) throw new HttpError(400, "Which session?");
  if (id === current) throw new HttpError(400, "That's this browser: use Sign out instead.");
  await revokeSession(db, user, id);
  return json({ ended: 1, sessions: await listSessions(db, user, current) });
});
