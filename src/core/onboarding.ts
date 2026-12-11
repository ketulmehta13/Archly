/**
 * The questions asked once after sign-up. The answers only tailor examples and
 * help us understand who uses Archly; every one of them is optional.
 */

export const ONBOARDING_ROLES = ["founder", "developer", "designer", "product", "agency", "student"] as const;
export const ONBOARDING_GOALS = ["new-app", "existing-app", "client-work", "learning"] as const;
export const TEAM_SIZES = ["solo", "2-5", "6-20", "20+"] as const;

export type OnboardingRole = (typeof ONBOARDING_ROLES)[number];
export type OnboardingGoal = (typeof ONBOARDING_GOALS)[number];
export type TeamSize = (typeof TEAM_SIZES)[number];

export const ROLE_LABEL: Record<OnboardingRole, string> = {
  founder: "Founder",
  developer: "Developer",
  designer: "Designer",
  product: "Product manager",
  agency: "Agency or freelancer",
  student: "Student",
};

export const GOAL_LABEL: Record<OnboardingGoal, string> = {
  "new-app": "Plan a new app",
  "existing-app": "Document an app I already have",
  "client-work": "Scope work for a client",
  learning: "Learn how apps are designed",
};

export const TEAM_SIZE_LABEL: Record<TeamSize, string> = {
  solo: "Just me",
  "2-5": "2–5 people",
  "6-20": "6–20 people",
  "20+": "More than 20",
};
