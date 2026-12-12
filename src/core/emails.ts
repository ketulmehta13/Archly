/**
 * Email templates admins can edit (Admin → Content → Emails). Each kind has a
 * built-in subject and body; an admin override replaces both. Templates use
 * {{placeholders}}; unknown placeholders are left as written so a typo shows
 * up in the preview instead of silently disappearing.
 */

export const EMAIL_KINDS = ["verification", "welcome", "limitReached", "templateApproved"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export interface EmailTemplate {
  subject: string;
  body: string;
}

export const EMAIL_INFO: Record<EmailKind, { label: string; when: string; placeholders: string[] }> = {
  verification: {
    label: "Email verification",
    when: "After sign-up, and when someone asks for the link again.",
    placeholders: ["name", "link"],
  },
  welcome: {
    label: "Welcome",
    when: "Once, right after a new account is created.",
    placeholders: ["name", "link"],
  },
  limitReached: {
    label: "AI limit reached",
    when: "The first time in a month that someone uses up their plan's AI requests.",
    placeholders: ["name", "plan", "limit", "link"],
  },
  templateApproved: {
    label: "Template approved",
    when: "When an admin approves a template someone submitted.",
    placeholders: ["name", "template", "link"],
  },
};

export const DEFAULT_EMAILS: Record<EmailKind, EmailTemplate> = {
  verification: {
    subject: "Confirm your email for Archly",
    body: "Hi {{name}},\n\nConfirm your email address to finish setting up your Archly account:\n\n{{link}}\n\nThe link works once and expires in 7 days. If you didn't sign up, you can ignore this email.",
  },
  welcome: {
    subject: "Welcome to Archly",
    body: "Hi {{name}},\n\nWelcome to Archly. Describe your app idea and Archly drafts the requirements, then the database, backend, frontend and design, for you to review step by step.\n\nStart your first project:\n{{link}}\n\nHappy building,\nArchly",
  },
  limitReached: {
    subject: "You've used this month's AI requests",
    body: "Hi {{name}},\n\nYou've used the {{limit}} AI requests included in the {{plan}} plan this month. Editing by hand keeps working, and the requests reset on the 1st.\n\nNeed more? Compare plans in your settings:\n{{link}}\n\nArchly",
  },
  templateApproved: {
    subject: "Your template \"{{template}}\" is live",
    body: "Hi {{name}},\n\nThanks for sharing \"{{template}}\". It's approved and now listed in the Archly template gallery for everyone to start from:\n\n{{link}}\n\nArchly",
  },
};

/** Sample values for the admin preview. */
export const PREVIEW_VALUES: Record<string, string> = {
  name: "Asha",
  link: "https://archly.app/…",
  plan: "Free",
  limit: "50",
  template: "Yoga studio bookings",
};

/** Fills {{placeholders}} from `values`; unknown ones stay as written. */
export function renderTemplate(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key: string) => values[key] ?? all);
}

/** The template in use for `kind`: the admin's override, or the built-in one. */
export function emailTemplate(kind: EmailKind, overrides: Record<string, EmailTemplate | undefined>): EmailTemplate {
  return overrides[kind] ?? DEFAULT_EMAILS[kind];
}

export function renderEmail(
  kind: EmailKind,
  overrides: Record<string, EmailTemplate | undefined>,
  values: Record<string, string>,
): EmailTemplate {
  const t = emailTemplate(kind, overrides);
  return { subject: renderTemplate(t.subject, values), body: renderTemplate(t.body, values) };
}
