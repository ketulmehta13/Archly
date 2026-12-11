import { randomBytes } from "node:crypto";
import { TICKET_CATEGORIES } from "@/core/site";
import type { TicketCategory } from "@/core/site";
import { audit } from "@/server/admin/audit";
import type { Db, TicketRecord, TicketStatus, UserRecord } from "@/server/db/types";
import { appBaseUrl, sendEmail } from "@/server/email";
import { HttpError } from "@/server/http";

/**
 * Support tickets: a user opens one from Settings → Help, admins answer from
 * the admin console, and both sides can keep replying until it's closed.
 */

export const MAX_OPEN_TICKETS = 5;
export const MAX_MESSAGES = 50;
const tid = () => `tkt_${randomBytes(9).toString("base64url")}`;

function clean(body: string): string {
  const text = body.trim();
  if (!text) throw new HttpError(400, "Write a message first.");
  if (text.length > 5000) throw new HttpError(400, "Messages are limited to 5,000 characters.");
  return text;
}

export async function createTicket(
  db: Db,
  user: UserRecord,
  input: { subject: string; category: TicketCategory; body: string },
  env: Record<string, string | undefined> = process.env,
): Promise<TicketRecord> {
  const subject = input.subject.trim().slice(0, 120);
  if (!subject) throw new HttpError(400, "Add a subject.");
  if (!TICKET_CATEGORIES.includes(input.category)) throw new HttpError(400, "Pick a category.");
  const open = (await db.tickets.find({ userId: user.id })).filter((t) => t.status !== "closed").length;
  if (open >= MAX_OPEN_TICKETS)
    throw new HttpError(429, `You have ${open} open requests. Close one, or reply on an existing one.`);
  const now = Date.now();
  const ticket: TicketRecord = {
    id: tid(),
    userId: user.id,
    email: user.email,
    name: user.name,
    subject,
    category: input.category,
    status: "open",
    messages: [{ from: "user", authorName: user.name || user.email, body: clean(input.body), at: now }],
    updatedAt: now,
    createdAt: now,
  };
  await db.tickets.insert(ticket);
  await audit(db, user, "support.opened", `ticket:${ticket.id}`, subject);
  // Optional heads-up to the support inbox; never blocks the request.
  if (env.SUPPORT_EMAIL)
    await sendEmail(
      {
        to: env.SUPPORT_EMAIL,
        subject: `[Archly support] ${subject}`,
        text: `${user.name} <${user.email}> (${input.category}):\n\n${ticket.messages[0]!.body}`,
      },
      env,
    ).catch(() => null);
  return ticket;
}

export async function listMyTickets(db: Db, user: UserRecord): Promise<TicketRecord[]> {
  return db.tickets.find({ userId: user.id }, { sort: { field: "updatedAt", dir: -1 }, limit: 50 });
}

async function mine(db: Db, user: UserRecord, id: string): Promise<TicketRecord> {
  const ticket = await db.tickets.findOne({ id, userId: user.id });
  if (!ticket) throw new HttpError(404, "Request not found.");
  return ticket;
}

function append(ticket: TicketRecord, message: TicketRecord["messages"][number]): TicketRecord["messages"] {
  if (ticket.messages.length >= MAX_MESSAGES) throw new HttpError(400, "This conversation is full. Open a new request.");
  return [...ticket.messages, message];
}

/** The customer replies; a closed ticket opens again. */
export async function replyAsUser(db: Db, user: UserRecord, id: string, body: string): Promise<TicketRecord> {
  const ticket = await mine(db, user, id);
  const now = Date.now();
  const next = await db.tickets.update(
    { id },
    {
      messages: append(ticket, { from: "user", authorName: user.name || user.email, body: clean(body), at: now }),
      status: "open",
      updatedAt: now,
    },
  );
  return next ?? ticket;
}

export async function closeMyTicket(db: Db, user: UserRecord, id: string): Promise<TicketRecord> {
  const ticket = await mine(db, user, id);
  return (await db.tickets.update({ id }, { status: "closed", updatedAt: Date.now() })) ?? ticket;
}

// ---------------------------------------------------------------- admin

export async function listTickets(db: Db, status?: TicketStatus): Promise<TicketRecord[]> {
  return db.tickets.find(status ? { status } : {}, { sort: { field: "updatedAt", dir: -1 }, limit: 500 });
}

export async function replyAsAdmin(
  db: Db,
  admin: UserRecord,
  id: string,
  body: string,
  req: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<TicketRecord> {
  const ticket = await db.tickets.findOne({ id });
  if (!ticket) throw new HttpError(404, "Ticket not found.");
  const now = Date.now();
  const text = clean(body);
  const next = await db.tickets.update(
    { id },
    {
      messages: append(ticket, { from: "admin", authorName: "Archly support", body: text, at: now }),
      status: "answered",
      updatedAt: now,
    },
  );
  await audit(db, admin, "support.replied", `ticket:${id}`, ticket.subject);
  await sendEmail(
    {
      to: ticket.email,
      subject: `Re: ${ticket.subject}`,
      text: `Hi ${ticket.name || "there"},\n\n${text}\n\nReply or follow the conversation in Archly: ${appBaseUrl(req, env)}/settings?tab=help\n\nArchly support`,
    },
    env,
  ).catch(() => null);
  return next ?? ticket;
}

export async function setTicketStatus(db: Db, admin: UserRecord, id: string, status: TicketStatus): Promise<TicketRecord> {
  const next = await db.tickets.update({ id }, { status, updatedAt: Date.now() });
  if (!next) throw new HttpError(404, "Ticket not found.");
  await audit(db, admin, "support.status", `ticket:${id}`, status);
  return next;
}
