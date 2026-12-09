import { route } from "@/server/api";
import { publicUser, sessionUser } from "@/server/auth";
import { json } from "@/server/http";

/** GET /api/auth — the signed-in user, or { user: null }. */
export const GET = route(async (req) => {
  const user = await sessionUser(req);
  return json({ user: user ? publicUser(user) : null });
});
