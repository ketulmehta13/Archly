import "server-only";

/**
 * Transactional email (password resets now, verification and invites later).
 * Sent through Resend's HTTP API when RESEND_API_KEY and EMAIL_FROM are set.
 * Otherwise email is off: nothing is sent, and outside production the message
 * is printed to the server console so local flows can still be completed.
 */

type Env = Record<string, string | undefined>;

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export const emailEnabled = (env: Env = process.env) => Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);

export async function sendEmail(message: EmailMessage, env: Env = process.env): Promise<{ sent: boolean }> {
  if (!emailEnabled(env)) {
    if (env.NODE_ENV !== "production" && env.NODE_ENV !== "test")
      console.info(`[email off] To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`);
    return { sent: false };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`Email to the provider failed with status ${res.status}.`);
    return { sent: res.ok };
  } catch {
    console.error("Couldn't reach the email provider.");
    return { sent: false };
  }
}

/**
 * The public base URL for links in emails. Never taken from the request in
 * production (a forged Host header would otherwise send users a reset link to
 * another site): APP_BASE_URL, then Vercel's production URL.
 */
export function appBaseUrl(req: Request, env: Env = process.env): string {
  const configured = env.APP_BASE_URL?.trim();
  const local = configured ? /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(configured) : false;
  // A leftover localhost value (copied from .env.example) is ignored in production.
  if (configured && !(local && env.NODE_ENV === "production")) return configured.replace(/\/+$/, "");
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.NODE_ENV === "production") throw new Error("APP_BASE_URL must be set to send links by email.");
  return new URL(req.url).origin;
}
