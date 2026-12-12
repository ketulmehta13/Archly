import { renderEmail } from "@/core/emails";
import type { EmailKind } from "@/core/emails";
import { getSettings } from "@/server/admin/settings";
import { DuplicateKeyError } from "@/server/db/types";
import type { Db } from "@/server/db/types";
import { sendEmail } from "@/server/email";

/**
 * Sends one of the admin-editable emails (src/core/emails.ts), rendered with
 * the admin's override if there is one. Email is best effort: a failure is
 * logged by sendEmail and never breaks the action that triggered it.
 */
export async function sendTemplateEmail(
  db: Db,
  kind: EmailKind,
  to: string,
  values: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
): Promise<{ sent: boolean }> {
  const { emails } = await getSettings(db);
  const { subject, body } = renderEmail(kind, emails, values);
  return sendEmail({ to, subject, text: body }, env).catch(() => ({ sent: false }));
}

/**
 * Sends `kind` at most once per `key` (e.g. once per user per month), using a
 * counter row as the "already sent" marker so concurrent requests send it once.
 */
export async function sendTemplateEmailOnce(
  db: Db,
  key: string,
  kind: EmailKind,
  to: string,
  values: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  try {
    await db.counters.insert({ id: `mail:${key}`, createdAt: Date.now(), count: 1 });
  } catch (e) {
    if (e instanceof DuplicateKeyError) return false;
    throw e;
  }
  await sendTemplateEmail(db, kind, to, values, env);
  return true;
}
