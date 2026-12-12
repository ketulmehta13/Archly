/**
 * Subscription plans: the defaults the database is seeded with (admins can
 * edit prices and limits later) and the shape every limit check reads.
 * `null` in a limit means unlimited.
 */

export const PLAN_IDS = ["free", "pro", "team"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export interface PlanLimits {
  /** Projects per workspace. */
  projects: number | null;
  /** AI drafts and questions per user per calendar month. */
  aiRequestsPerMonth: number | null;
  /** Members per workspace, the owner included. */
  members: number | null;
  /** The starter project .zip in the Export step. */
  starterExport: boolean;
  /** Creating issues on a GitHub repository from the Export step. */
  githubIssues: boolean;
}

export interface PlanDef {
  id: PlanId;
  name: string;
  tagline: string;
  /** Monthly price in whole rupees (payments go through Razorpay in INR). */
  priceMonthly: number;
  limits: PlanLimits;
  /** Bullet points for the pricing table. */
  features: string[];
  /** Shown as the recommended plan. */
  highlighted?: boolean;
  /** Hidden plans stay valid for existing workspaces but are not offered. */
  active: boolean;
}

export const DEFAULT_PLANS: PlanDef[] = [
  {
    id: "free",
    name: "Free",
    tagline: "For trying an idea end to end.",
    priceMonthly: 0,
    limits: { projects: 3, aiRequestsPerMonth: 50, members: 1, starterExport: false, githubIssues: false },
    features: ["3 projects", "50 AI requests a month", "All five modules and the health score", "Spec document, SQL, Prisma and OpenAPI export"],
    active: true,
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "For builders shipping real apps.",
    priceMonthly: 799,
    limits: { projects: 50, aiRequestsPerMonth: 1000, members: 3, starterExport: true, githubIssues: true },
    features: ["50 projects", "1,000 AI requests a month", "Starter project export that builds", "GitHub issues and pull requests", "Up to 3 members"],
    highlighted: true,
    active: true,
  },
  {
    id: "team",
    name: "Team",
    tagline: "For studios and product teams.",
    priceMonthly: 2499,
    limits: { projects: null, aiRequestsPerMonth: 5000, members: 15, starterExport: true, githubIssues: true },
    features: ["Unlimited projects", "5,000 AI requests a month", "Up to 15 members with roles", "Everything in Pro", "Priority support"],
    active: true,
  },
];

/**
 * Paid plans switch. OFF for the demo: everyone can use everything for free,
 * with no project, member or monthly AI limit (the global daily AI budget still
 * applies), and the pricing, upgrade and "Plan" screens are hidden.
 *
 * Set to `true` to bring the ₹ plans back. Nothing else was removed: the plans
 * table, the admin Plans and Upgrades pages, and every limit check are intact.
 */
export const PAID_PLANS_ENABLED = false;

/** What every workspace gets while paid plans are off. */
export const DEMO_LIMITS: PlanLimits = {
  projects: null,
  aiRequestsPerMonth: null,
  members: null,
  starterExport: true,
  githubIssues: true,
};

/** The plan as enforced: unchanged with paid plans on, unlimited (demo) with them off. */
export const effectivePlan = (plan: PlanDef): PlanDef => (PAID_PLANS_ENABLED ? plan : { ...plan, limits: DEMO_LIMITS });

export const findPlan = (plans: readonly PlanDef[], id: string | undefined): PlanDef =>
  plans.find((p) => p.id === id) ?? plans.find((p) => p.id === "free") ?? DEFAULT_PLANS[0]!;

/** "₹799" / "Free". */
export const priceLabel = (plan: Pick<PlanDef, "priceMonthly">): string =>
  plan.priceMonthly === 0 ? "Free" : `₹${plan.priceMonthly.toLocaleString("en-IN")}`;

/** "3", "Unlimited". */
export const limitLabel = (n: number | null): string => (n === null ? "Unlimited" : n.toLocaleString("en-IN"));

/** True when `used` has reached the limit (an unlimited limit never is). */
export const atLimit = (limit: number | null, used: number): boolean => limit !== null && used >= limit;
