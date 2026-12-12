import type { OpError, OpWarning } from "@/core/ops/issues";
import type { SpecOp } from "@/core/ops/spec";
import type { PlanId, PlanLimits } from "@/core/plans";
import type { Dialect, Schema } from "@/core/schema/types";
import type { ModuleId } from "@/core/modules/common";
import type { SpecExtras } from "@/core/spec/types";
import type { Positions } from "@/lib/graph";
import type { VersionSource } from "@/lib/versions";

/**
 * Persistent records. Ids are app-generated strings (Mongo stores them as
 * `_id`), timestamps are epoch milliseconds. Both stores (Mongo and the
 * JSON-file fallback) implement the same equality-filter collection API.
 */

/**
 * An account. Every field after createdAt was added later and is optional:
 * records saved before then must keep working exactly as before, so a missing
 * field always means the permissive default (verified, active, a regular user,
 * onboarding done). Never make sign-in depend on a field being present.
 */
export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: number;
  /** false only for accounts created after verification existed and not verified yet. */
  emailVerified?: boolean;
  verifiedAt?: number;
  /** "admin" opens /admin. Missing = a regular user. */
  role?: "user" | "admin";
  /** Missing = active. */
  status?: "active" | "suspended";
  /** Set on sign-up; cleared when onboarding is finished or skipped. */
  onboardingPending?: boolean;
  onboarding?: { role?: string; goal?: string; teamSize?: string; plan?: PlanId };
  lastLoginAt?: number;
  /** Sessions signed before this time (and without a stored session) are signed out: "log out other devices". */
  sessionsRevokedBefore?: number;
}

/** A signed-in browser. The session cookie carries its id; revoking it signs that browser out. */
export interface SessionRecord {
  id: string;
  userId: string;
  userAgent: string;
  /** Shortened client address (last part masked), for "where is this". */
  ip: string;
  lastSeenAt: number;
  revokedAt: number | null;
  createdAt: number;
}

/** Thumbs up / down on an AI draft, with an optional note, for the admin feedback queue. */
export interface FeedbackRecord {
  id: string;
  userId: string;
  userEmail: string;
  projectId: string;
  messageId: string;
  module: string;
  rating: "up" | "down";
  note: string;
  /** The user's request and the AI's reply, copied so the queue reads on its own. */
  request: string;
  reply: string;
  status: "open" | "resolved";
  resolvedBy?: string | null;
  resolvedAt?: number | null;
  createdAt: number;
}

export type SubmissionStatus = "pending" | "approved" | "rejected";

/** A project a user offers as a public template; admins approve or reject it. */
export interface TemplateSubmissionRecord {
  id: string;
  userId: string;
  userEmail: string;
  projectId: string;
  name: string;
  description: string;
  dialect: Dialect;
  /** Snapshot taken at submission: later edits to the project don't change the template. */
  schema: Schema;
  spec: SpecExtras;
  status: SubmissionStatus;
  decidedBy?: string | null;
  decidedAt?: number | null;
  decisionNote?: string;
  createdAt: number;
}

/** One saved version of a module agent's extra instructions (prompt manager). */
export interface PromptVersionRecord {
  id: string;
  module: string;
  /** 1, 2, 3… per module. */
  n: number;
  text: string;
  note: string;
  authorId: string;
  authorEmail: string;
  createdAt: number;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  /** Workspace the project belongs to. Projects saved before workspaces existed get their owner's personal workspace on first access. */
  workspaceId?: string;
  name: string;
  dialect: Dialect;
  /** Working copy of the database module (spec.database): autosaved edits land here without creating a version. */
  currentSchema: Schema;
  /** Every other spec section (requirements, backend, frontend, design, table tags). Missing on projects saved before modules existed. */
  spec?: SpecExtras;
  positions: Positions;
  /** Version the working copy is based on. */
  currentVersion: number;
  /** Highest version number ever created (numbers are never reused). */
  latestVersion: number;
  /** Version numbers undone with /undo, newest last; cleared by any new change. */
  redo: number[];
  /** Incremented on every write; clients send it back to detect concurrent edits. */
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface VersionRecord {
  id: string;
  projectId: string;
  n: number;
  label: string;
  source: VersionSource;
  /** Version this one was derived from (undo walks this chain). */
  parent: number | null;
  schema: Schema;
  /** The other spec sections at this version (missing on versions saved before modules existed). */
  spec?: SpecExtras;
  /** Module the change was made in ("mixed" for a batch spanning modules). */
  module?: ModuleId | "mixed";
  /** Spec ops: database ops keep their original shape. */
  ops: SpecOp[];
  authorId: string | null;
  createdAt: number;
}

export type DraftStatus = "pending" | "applied" | "discarded" | "superseded";

export interface ChatMessageRecord {
  id: string;
  projectId: string;
  role: "user" | "assistant";
  /** Module chat the message belongs to (missing = database). */
  module?: ModuleId;
  content: string;
  draft?: { ops: SpecOp[]; warnings: OpWarning[]; status: DraftStatus; attempts: number };
  error?: { message: string; errors?: OpError[] };
  provider?: string;
  createdAt: number;
}

export interface ShareRecord {
  id: string;
  projectId: string;
  token: string;
  role: "view" | "comment";
  createdBy: string;
  createdAt: number;
  revokedAt: number | null;
}

export interface CommentRecord {
  id: string;
  projectId: string;
  authorId: string | null;
  authorName: string;
  /** Optional anchor: the id of any item (table, column, feature, endpoint, page, …). */
  target: string | null;
  /** Module the anchored item belongs to (missing = database). */
  module?: ModuleId;
  body: string;
  createdAt: number;
}

export type WorkspaceRole = "owner" | "editor" | "viewer";

export interface WorkspaceRecord {
  id: string;
  name: string;
  /** Current owner (ownership can be transferred). */
  ownerId: string;
  /** The workspace created automatically for a user. */
  personal: boolean;
  /** Subscription plan. Missing = free. */
  plan?: PlanId;
  planSince?: number;
  /** Missing = active. A suspended workspace's projects can't be opened or changed. */
  status?: "active" | "suspended";
  /** Admin overrides of the plan's limits for this workspace only (missing key = the plan's value). */
  limits?: Partial<PlanLimits>;
  createdAt: number;
  updatedAt: number;
}

export interface MemberRecord {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  createdAt: number;
}

/** What a one-time token is for. */
export type TokenKind = "reset" | "verify";

/**
 * A one-time token (password reset, email verification). Only a SHA-256 of
 * the secret is stored, as the id: a leaked database cannot be used to reset
 * passwords. Consuming a token deletes every token of that kind for the user.
 */
interface TokenRecord {
  id: string;
  userId: string;
  kind: TokenKind;
  expiresAt: number;
  createdAt: number;
}

/** A named counter, e.g. AI requests per UTC day for the global budget. */
interface CounterRecord {
  id: string;
  createdAt: number;
  count: number;
}

/** A subscription plan as stored (seeded from DEFAULT_PLANS, editable in the admin). */
export interface PlanRecord {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthly: number;
  limits: PlanLimits;
  features: string[];
  highlighted?: boolean;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Monthly usage per user; id is "<userId>:<YYYY-MM>". */
interface UsageRecord {
  id: string;
  userId: string;
  month: string;
  aiRequests: number;
  createdAt: number;
}

export type UpgradeStatus = "pending" | "approved" | "rejected" | "cancelled";

/** A request to move a workspace to another plan, approved by an admin (or completed by a payment). */
export interface UpgradeRequestRecord {
  id: string;
  workspaceId: string;
  userId: string;
  fromPlan: PlanId;
  plan: PlanId;
  status: UpgradeStatus;
  note: string;
  /** Payment reference from the payment provider, when one was used. */
  paymentRef?: string | null;
  decidedBy?: string | null;
  decidedAt?: number | null;
  decisionNote?: string;
  createdAt: number;
}

/** An invitation to a workspace. Only a SHA-256 of the link's secret is stored, as `tokenHash`. */
export interface InviteRecord {
  id: string;
  workspaceId: string;
  email: string;
  role: Exclude<WorkspaceRole, "owner">;
  tokenHash: string;
  invitedBy: string;
  expiresAt: number;
  acceptedAt?: number | null;
  createdAt: number;
}

/** Who did what, for the admin audit log. */
export interface AuditRecord {
  id: string;
  actorId: string | null;
  actorEmail: string;
  action: string;
  /** What it was done to, e.g. "user:usr_…", "plan:pro", "workspace:wsp_…". */
  target: string;
  detail?: string;
  createdAt: number;
}

export interface FindOptions<T> {
  sort?: { field: keyof T; dir: 1 | -1 };
  limit?: number;
}

export interface Collection<T extends { id: string }> {
  findOne(filter: Partial<T>): Promise<T | null>;
  find(filter: Partial<T>, options?: FindOptions<T>): Promise<T[]>;
  count(filter: Partial<T>): Promise<number>;
  /** Throws DuplicateKeyError on a unique-key clash. */
  insert(doc: T): Promise<T>;
  /** Patches the record matching `filter`; returns the updated record or null. */
  update(filter: Partial<T>, patch: Partial<T>): Promise<T | null>;
  deleteMany(filter: Partial<T>): Promise<number>;
}

/** Site-wide settings managed in the admin console (a single record, id "app"). */
export interface SettingsRecord {
  id: string;
  /** Feature switches; a missing key means the default in src/server/admin/settings.ts. */
  flags: Record<string, boolean>;
  /** Extra instructions appended to each module agent's system prompt, by module id. */
  prompts: Record<string, string>;
  hiddenTemplates: string[];
  hiddenPresets: string[];
  banner: { text: string; href: string; tone: "info" | "warning"; active: boolean };
  landing: { headline: string; subheadline: string };
  /** Landing page FAQ (missing = the built-in one). */
  faq?: { q: string; a: string }[];
  /** AI limits: per-plan daily requests and a global daily cap (null = no limit). */
  ai?: { dailyPerPlan: Partial<Record<PlanId, number | null>>; globalDailyCap: number | null };
  /** Email template overrides by kind (missing = the built-in text). */
  emails?: Record<string, { subject: string; body: string }>;
  /** The prompt version currently active per module. */
  activePrompts?: Record<string, string>;
  updatedBy: string | null;
  updatedAt: number;
  createdAt: number;
}

/** One AI completion (each retry is its own row), for the admin console. */
export interface AiLogRecord {
  id: string;
  userId: string | null;
  projectId: string | null;
  /** draft (database), module (another module's agent), ask, or demo (signed-out /try). */
  kind: string;
  module: string | null;
  provider: string;
  model: string;
  ok: boolean;
  error: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  createdAt: number;
}

export type TicketStatus = "open" | "answered" | "closed";

interface TicketMessage {
  from: "user" | "admin";
  authorName: string;
  body: string;
  at: number;
}

export interface TicketRecord {
  id: string;
  userId: string;
  email: string;
  name: string;
  subject: string;
  category: string;
  status: TicketStatus;
  messages: TicketMessage[];
  updatedAt: number;
  createdAt: number;
}

export interface Db {
  kind: "mongo" | "file" | "memory";
  users: Collection<UserRecord>;
  projects: Collection<ProjectRecord>;
  versions: Collection<VersionRecord>;
  messages: Collection<ChatMessageRecord>;
  shares: Collection<ShareRecord>;
  comments: Collection<CommentRecord>;
  counters: Collection<CounterRecord>;
  workspaces: Collection<WorkspaceRecord>;
  members: Collection<MemberRecord>;
  tokens: Collection<TokenRecord>;
  plans: Collection<PlanRecord>;
  usage: Collection<UsageRecord>;
  upgrades: Collection<UpgradeRequestRecord>;
  invites: Collection<InviteRecord>;
  audit: Collection<AuditRecord>;
  settings: Collection<SettingsRecord>;
  ailogs: Collection<AiLogRecord>;
  tickets: Collection<TicketRecord>;
  sessions: Collection<SessionRecord>;
  feedback: Collection<FeedbackRecord>;
  submissions: Collection<TemplateSubmissionRecord>;
  promptVersions: Collection<PromptVersionRecord>;
}

export class DuplicateKeyError extends Error {
  constructor(readonly key: string) {
    super(`Duplicate value for ${key}`);
    this.name = "DuplicateKeyError";
  }
}

export class DbConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbConfigError";
  }
}
