/**
 * Site-wide settings that admins manage: feature switches, extra AI
 * instructions per module, hidden templates and design presets, an announcement
 * banner and the landing headline. Shared by the server (defaults, checks) and
 * the admin console (labels).
 */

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

export type BannerTone = "info" | "warning";

export interface SiteBanner {
  text: string;
  href: string;
  tone: BannerTone;
  active: boolean;
}

export interface SiteSettings {
  flags: Record<FlagId, boolean>;
  /** Extra instructions for each module's AI agent (empty = none). */
  prompts: Record<string, string>;
  hiddenTemplates: string[];
  hiddenPresets: string[];
  banner: SiteBanner;
  landing: { headline: string; subheadline: string };
  updatedBy: string | null;
  updatedAt: number;
}

/** What every visitor may read (no prompts, no admin details). */
export interface PublicSite {
  banner: SiteBanner | null;
  hiddenTemplates: string[];
  hiddenPresets: string[];
  landing: { headline: string; subheadline: string };
  flags: Record<FlagId, boolean>;
}

export const MAX_PROMPT_CHARS = 4000;

export const DEFAULT_SETTINGS: SiteSettings = {
  flags: Object.fromEntries(FLAG_IDS.map((f) => [f, FLAGS[f].default])) as Record<FlagId, boolean>,
  prompts: {},
  hiddenTemplates: [],
  hiddenPresets: [],
  banner: { text: "", href: "", tone: "info", active: false },
  landing: { headline: "", subheadline: "" },
  updatedBy: null,
  updatedAt: 0,
};

export const toPublicSite = (s: SiteSettings): PublicSite => ({
  banner: s.banner.active && s.banner.text.trim() ? s.banner : null,
  hiddenTemplates: s.hiddenTemplates,
  hiddenPresets: s.hiddenPresets,
  landing: s.landing,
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
