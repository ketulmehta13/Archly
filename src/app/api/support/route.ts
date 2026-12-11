import { z } from "zod";
import { TICKET_CATEGORIES } from "@/core/site";
import { authed, route } from "@/server/api";
import { enforceRateLimit, json, readJson } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";
import { closeMyTicket, createTicket, listMyTickets, replyAsUser } from "@/server/support/tickets";

/**
 * Your support requests.
 *   GET   → { tickets }
 *   POST  → { subject, category, body }: open a request
 *   PATCH → { id, body } reply, or { id, close: true } close it
 */

const limiter = createRateLimiter({ limit: 10, windowMs: 60 * 60_000 });

export const GET = route(async (req) => {
  const { user, db } = await authed(req);
  return json({ tickets: await listMyTickets(db, user) });
});

const createSchema = z.strictObject({
  subject: z.string().trim().min(1, "Add a subject.").max(120),
  category: z.enum(TICKET_CATEGORIES),
  body: z.string().trim().min(1, "Write a message first.").max(5000),
});

export const POST = route(async (req) => {
  const { user, db } = await authed(req);
  enforceRateLimit(limiter, user.id, "support requests");
  const body = await readJson(req, createSchema, 12_000);
  return json({ ticket: await createTicket(db, user, body) }, { status: 201 });
});

const patchSchema = z.union([
  z.strictObject({ id: z.string().min(1).max(64), body: z.string().trim().min(1).max(5000) }),
  z.strictObject({ id: z.string().min(1).max(64), close: z.literal(true) }),
]);

export const PATCH = route(async (req) => {
  const { user, db } = await authed(req);
  const body = await readJson(req, patchSchema, 12_000);
  if ("close" in body) return json({ ticket: await closeMyTicket(db, user, body.id) });
  enforceRateLimit(limiter, user.id, "support replies");
  return json({ ticket: await replyAsUser(db, user, body.id, body.body) });
});
