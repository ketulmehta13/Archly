import { z } from "zod";
import { authed, route } from "@/server/api";
import { enforceRateLimit, HttpError, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";
import {
  changeMemberRole,
  inviteMember,
  listMembers,
  removeMember,
  revokeInvite,
  transferOwnership,
} from "@/server/workspaces/members";

/**
 * People in a workspace.
 *   GET    → { members, invites (owner only), role }
 *   POST   → { email, role }: invite someone (owner only)
 *   PATCH  → { userId, role } change a role, or { transferTo } hand over ownership (owner only)
 *   DELETE → ?userId=<id> remove a member (or yourself, to leave), or ?invite=<id> withdraw an invite
 */

type Params = { id: string };

export const GET = route<Params>(async (req, { id }) => {
  const { user, db } = await authed(req);
  return json(await listMembers(db, user, id));
});

const inviteLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 60_000 });
const inviteSchema = z.strictObject({
  email: z.email("Enter a valid email address.").trim().toLowerCase().max(254),
  role: z.enum(["editor", "viewer"]),
});

export const POST = route<Params>(async (req, { id }) => {
  const { user, db } = await authed(req);
  enforceRateLimit(inviteLimiter, user.id, "invitations");
  const body = await readJson(req, inviteSchema, 2_000);
  return json(await inviteMember(db, user, id, body, req), { status: 201 });
});

const patchSchema = z.union([
  z.strictObject({ userId: z.string().min(1).max(64), role: z.enum(["editor", "viewer"]) }),
  z.strictObject({ transferTo: z.string().min(1).max(64) }),
]);

export const PATCH = route<Params>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, patchSchema, 2_000);
  if ("transferTo" in body) await transferOwnership(db, user, id, body.transferTo);
  else await changeMemberRole(db, user, id, body.userId, body.role);
  return json(await listMembers(db, user, id));
});

export const DELETE = route<Params>(async (req, { id }) => {
  const { user, db } = await authed(req);
  const params = new URL(req.url).searchParams;
  const memberId = params.get("userId");
  const inviteId = params.get("invite");
  if (inviteId) await revokeInvite(db, user, id, inviteId);
  else if (memberId) await removeMember(db, user, id, memberId);
  else throw new HttpError(400, "Who should be removed?");
  return json({ ok: true });
});
