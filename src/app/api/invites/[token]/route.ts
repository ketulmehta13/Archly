import { authed, route } from "@/server/api";
import { getDb } from "@/server/db";
import { clientIp, enforceRateLimit, json } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";
import { workspaceCookie } from "@/server/workspaces/current";
import { acceptInvite, inviteInfo } from "@/server/workspaces/members";

/**
 * An invitation link (/invite/<secret>).
 *   GET  → { invite: { workspaceName, inviterName, email, role, status } }: no sign-in needed
 *   POST → accept it as the signed-in user; the workspace becomes the current one
 */

type Params = { token: string };
const lookups = createRateLimiter({ limit: 30, windowMs: 60_000 });

export const GET = route<Params>(async (req, { token }) => {
  enforceRateLimit(lookups, clientIp(req), "invitation lookups");
  return json({ invite: await inviteInfo(await getDb(), token) });
});

export const POST = route<Params>(async (req, { token }) => {
  const { user, db } = await authed(req);
  enforceRateLimit(lookups, user.id, "invitation attempts");
  const { workspaceId } = await acceptInvite(db, user, token);
  const res = json({ workspaceId });
  res.headers.append("Set-Cookie", workspaceCookie(workspaceId));
  return res;
});
