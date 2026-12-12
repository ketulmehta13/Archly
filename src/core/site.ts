/**
 * Site-wide settings that admins manage: feature switches, extra AI
 * instructions per module, hidden templates and design presets, an announcement
 * banner and the landing headline. Shared by the server (defaults, checks) and
 * the admin console (labels).
 */

import { PAID_PLANS_ENABLED } from "./plans";

export const FLAG_IDS = ["signups", "ai", "demoAi", "github", "invites"] as const;
export type FlagId = (typeof FLAG_IDS)[number];

export const FLAGS: Record<FlagId, { label: string; description: string; default: boolean }> = {
  signups: {
    label: "New sign-ups",
    description: "Off: the sign-up page and API refuse new accounts. Existing accounts still sign in.",
    default: true,
  },
  ai: {
    label: "AI in projects",
    description: "Off: AI drafting and questions are paused for everyone; editing by hand still works.",
    default: true,
  },
  demoAi: {
    label: "AI in the signed-out scratch editor",
    description: "Off: /try works without AI, so anonymous visitors can't spend the AI budget.",
    default: true,
  },
  github: {
    label: "GitHub pull requests and issues",
    description: "Off: the Export step can't open pull requests or create issues.",
    default: true,
  },
  invites: {
    label: "Workspace invitations",
    description: "Off: owners can't send new invitations. Existing links still work.",
    default: true,
  },
};

type BannerTone = "info" | "warning";

interface SiteBanner {
  text: string;
  href: string;
  tone: BannerTone;
  active: boolean;
}

export interface FaqItem {
  q: string;
  a: string;
}

/** The landing page FAQ until an admin edits it. */
export const DEFAULT_FAQ: FaqItem[] = [
  {
    q: "What does Archly produce?",
    a: "A blueprint you can build from: requirements, a database schema with migrations, an API with permissions, pages and routes, and a design theme. The Export step turns it into a Next.js starter project, a spec document (Markdown or PDF), OpenAPI, SQL, Prisma and a list of GitHub issues.",
  },
  {
    q: "Does the AI change my project on its own?",
    a: "No. Every AI answer is a draft of small typed edits. They are validated, shown as highlights in the module, and only applied when you accept them. Undo and version history cover everything.",
  },
  {
    q: "Does the starter project really build?",
    a: "Yes. It is a Next.js App Router project with your pages, API route handlers, theme, Prisma schema and SQL. Run npm install and npm run build, then replace the in-memory store with your database.",
  },
  {
    q: "Which databases and stacks are supported?",
    a: "PostgreSQL and MySQL schemas, with SQL, Prisma and Mongoose output. The backend and frontend modules describe the app independently of the stack; the starter uses Next.js.",
  },
  {
    q: "Can I work with my team?",
    a: "Workspaces have owner, editor and viewer roles, and any project can be shared with a view or comment link.",
  },
  {
    ...(PAID_PLANS_ENABLED
      ? {
          q: "How does billing work?",
          a: "The Free plan needs no card. Paid plans are billed monthly in rupees; upgrade requests are handled from your account settings.",
        }
      : {
          q: "Does it cost anything?",
          a: "No. Archly is free to use right now, with no limits on projects, members or exports, and no card needed.",
        }),
  },
];

export const MAX_FAQ_ITEMS = 20;

/** AI limits set in the admin: requests per user per UTC day by plan, and all users together. `null` = no limit. */
export interface AiLimits {
  dailyPerPlan: Record<"free" | "pro" | "team", number | null>;
  globalDailyCap: number | null;
}

export const DEFAULT_AI_LIMITS: AiLimits = { dailyPerPlan: { free: null, pro: null, team: null }, globalDailyCap: null };

export interface SiteSettings {
  flags: Record<FlagId, boolean>;
  /** Extra instructions for each module's AI agent (empty = none): the active prompt version's text. */
  prompts: Record<string, string>;
  /** The id of the active prompt version per module (missing = none saved as a version yet). */
  activePrompts: Record<string, string>;
  hiddenTemplates: string[];
  hiddenPresets: string[];
  banner: SiteBanner;
  landing: { headline: string; subheadline: string };
  faq: FaqItem[];
  ai: AiLimits;
  /** Email template overrides by kind; missing kinds use the built-in text (src/core/emails.ts). */
  emails: Record<string, { subject: string; body: string }>;
  updatedBy: string | null;
  updatedAt: number;
}

/** What every visitor may read (no prompts, no admin details). */
export interface PublicSite {
  banner: SiteBanner | null;
  hiddenTemplates: string[];
  hiddenPresets: string[];
  landing: { headline: string; subheadline: string };
  faq: FaqItem[];
  flags: Record<FlagId, boolean>;
}

export const MAX_PROMPT_CHARS = 4000;

export const DEFAULT_SETTINGS: SiteSettings = {
  flags: Object.fromEntries(FLAG_IDS.map((f) => [f, FLAGS[f].default])) as Record<FlagId, boolean>,
  prompts: {},
  activePrompts: {},
  hiddenTemplates: [],
  hiddenPresets: [],
  banner: { text: "", href: "", tone: "info", active: false },
  landing: { headline: "", subheadline: "" },
  faq: DEFAULT_FAQ,
  ai: DEFAULT_AI_LIMITS,
  emails: {},
  updatedBy: null,
  updatedAt: 0,
};

export const toPublicSite = (s: SiteSettings): PublicSite => ({
  banner: s.banner.active && s.banner.text.trim() ? s.banner : null,
  hiddenTemplates: s.hiddenTemplates,
  hiddenPresets: s.hiddenPresets,
  landing: s.landing,
  faq: s.faq,
  flags: s.flags,
});

export const TICKET_CATEGORIES = ["question", "bug", "billing", "account", "feedback"] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export const TICKET_CATEGORY_LABEL: Record<TicketCategory, string> = {
  question: "Question",
  bug: "Something is broken",
  billing: "Plan or payment",
  account: "Account or sign-in",
  feedback: "Feedback or idea",
};
