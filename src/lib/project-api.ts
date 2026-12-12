import type { EmailKind, EmailTemplate } from "@/core/emails";
import type { ModuleId } from "@/core/modules/common";
import type { PlanDef, PlanId } from "@/core/plans";
import type { AccountDTO } from "@/server/account/service";
import type { SessionDTO } from "@/server/auth/sessions";
import type { AdminOverview, AdminUpgradeRow, AdminUserRow } from "@/server/admin/service";
import type { Checkout } from "@/server/billing/payments";
import type { UpgradeDTO } from "@/server/billing/service";
import type { AuditRecord, TicketRecord, TicketStatus } from "@/server/db/types";
import type { AdminShareRow } from "@/server/admin/service";
import type { AdminWorkspaceDetail, AdminWorkspaceRow } from "@/server/admin/workspaces";
import type { AiLogRow, AiStats, SystemInfo } from "@/server/admin/settings";
import type { PublicSite, SiteSettings, TicketCategory } from "@/core/site";
import type { InviteDTO, InviteInfo, MemberDTO } from "@/server/workspaces/members";
import type { OpWarning } from "@/core/ops/issues";
import type { SpecOp } from "@/core/ops/spec";
import type { Dialect, Schema } from "@/core/schema/types";
import type { ModuleStatus } from "@/core/spec/progress";
import type { SpecExtras } from "@/core/spec/types";
import type { ChatMessage } from "./chat-history";
import type { Positions } from "./graph";
import type { Version, VersionSource } from "./versions";

/** Browser-side client for the project API (shapes mirror src/server/projects/service.ts). */

export type { AccountDTO, AdminOverview, AdminUpgradeRow, AdminUserRow, AuditRecord, InviteDTO, InviteInfo, MemberDTO, UpgradeDTO };
export type { AdminWorkspaceDetail, AdminWorkspaceRow };
export type { AdminShareRow, AiLogRow, AiStats, PublicSite, SessionDTO, SiteSettings, SystemInfo, TicketRecord, TicketStatus };

export interface BillingDTO {
  plans: PlanDef[];
  workspace: { id: string; name: string; personal: boolean; role: WorkspaceRole; planSince: number | null };
  plan: PlanDef;
  usage: { month: string; projects: number; members: number; openInvites: number; aiRequests: number };
  pending: UpgradeDTO | null;
  history: UpgradeDTO[];
  payments: { provider: string; configured: boolean };
}

export interface MembersDTO {
  members: MemberDTO[];
  invites: InviteDTO[];
  role: WorkspaceRole;
}

export type WorkspaceRole = "owner" | "editor" | "viewer";

export interface WorkspaceDTO {
  id: string;
  name: string;
  personal: boolean;
  role: WorkspaceRole;
  createdAt: number;
}

export interface ProjectDTO {
  id: string;
  name: string;
  dialect: Dialect;
  schema: Schema;
  spec: SpecExtras;
  workspaceId: string | null;
  role: WorkspaceRole;
  positions: Positions;
  currentVersion: number;
  latestVersion: number;
  revision: number;
  canRedo: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  dialect: Dialect;
  tables: number;
  relations: number;
  currentVersion: number;
  createdAt: number;
  updatedAt: number;
  health: number;
  modules: ModuleStatus[];
  pitch: string;
}

export type VersionDTO = Version & { parent: number | null };

export type ShareRole = "view" | "comment";
export interface ShareDTO {
  id: string;
  token: string;
  role: ShareRole;
  createdAt: number;
}

export interface CommentDTO {
  id: string;
  authorName: string;
  /** The requester wrote it, or owns the project: they may delete it. */
  mine: boolean;
  /** Table or column id, or null for the whole schema. */
  target: string | null;
  body: string;
  createdAt: number;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** A refusal because the workspace's plan doesn't allow it (HTTP 402, details.code "plan_limit"). */
export function isPlanLimit(e: unknown): e is ApiError {
  return (
    e instanceof ApiError &&
    e.status === 402 &&
    typeof e.details === "object" &&
    e.details !== null &&
    (e.details as { code?: unknown }).code === "plan_limit"
  );
}

/** Where the "Upgrade" button of a plan-limit message goes. */
export const UPGRADE_URL = "/settings?tab=plan";

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Couldn't reach the server. Check your connection.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; details?: unknown };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`, data.details);
  return data;
}

const base = (id: string) => `/api/projects/${encodeURIComponent(id)}`;
const wsMembers = (id: string) => `/api/workspaces/${encodeURIComponent(id)}/members`;

type Committed = { project: ProjectDTO; version: VersionDTO | null; warnings: OpWarning[] };

export const api = {
  // account
  account: () => request<{ account: AccountDTO }>("GET", "/api/account"),
  updateName: (name: string) => request<{ account: AccountDTO }>("PATCH", "/api/account", { name }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>("PATCH", "/api/account", { currentPassword, newPassword }),
  sessions: () => request<{ sessions: SessionDTO[] }>("GET", "/api/account/sessions"),
  endSession: (id: string) =>
    request<{ ended: number; sessions: SessionDTO[] }>("DELETE", `/api/account/sessions?id=${encodeURIComponent(id)}`),
  endOtherSessions: () => request<{ ended: number; sessions: SessionDTO[] }>("DELETE", "/api/account/sessions?others=1"),
  deleteAccount: (email: string, password: string) => request<{ ok: true }>("POST", "/api/account/delete", { email, password }),
  resendVerification: () =>
    request<{ alreadyVerified: boolean; sent: boolean; devUrl?: string }>("POST", "/api/account", {
      action: "resend-verification",
    }),
  finishOnboarding: (answers: { role?: string; goal?: string; teamSize?: string; plan?: PlanId }) =>
    request<{ account: AccountDTO }>("POST", "/api/account", { action: "onboarding", ...answers }),
  verifyEmail: (token: string) => request<{ user: { email: string } }>("POST", "/api/auth/verify", { token }),
  // plan and usage of the current workspace
  /** Plan and usage of the current workspace, or of a project's workspace. */
  billing: (projectId?: string) =>
    request<BillingDTO>("GET", projectId ? `/api/billing?project=${encodeURIComponent(projectId)}` : "/api/billing"),
  requestPlan: (plan: PlanId, note?: string) =>
    request<{ applied: boolean; request: UpgradeDTO | null; checkout: Checkout | null }>("POST", "/api/billing", {
      plan,
      ...(note ? { note } : {}),
    }),
  cancelPlanRequest: (id: string) =>
    request<{ ok: true }>("DELETE", `/api/billing?request=${encodeURIComponent(id)}`),
  // members and invitations
  members: (workspaceId: string) => request<MembersDTO>("GET", wsMembers(workspaceId)),
  invite: (workspaceId: string, email: string, role: "editor" | "viewer") =>
    request<{ invite: InviteDTO; sent: boolean; devUrl?: string }>("POST", wsMembers(workspaceId), { email, role }),
  setMemberRole: (workspaceId: string, userId: string, role: "editor" | "viewer") =>
    request<MembersDTO>("PATCH", wsMembers(workspaceId), { userId, role }),
  transferOwnership: (workspaceId: string, transferTo: string) =>
    request<MembersDTO>("PATCH", wsMembers(workspaceId), { transferTo }),
  removeMember: (workspaceId: string, userId: string) =>
    request<{ ok: true }>("DELETE", `${wsMembers(workspaceId)}?userId=${encodeURIComponent(userId)}`),
  revokeInvite: (workspaceId: string, inviteId: string) =>
    request<{ ok: true }>("DELETE", `${wsMembers(workspaceId)}?invite=${encodeURIComponent(inviteId)}`),
  inviteInfo: (token: string) => request<{ invite: InviteInfo }>("GET", `/api/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) =>
    request<{ workspaceId: string }>("POST", `/api/invites/${encodeURIComponent(token)}`),
  // site settings everyone may read
  site: () => request<{ site: PublicSite }>("GET", "/api/site"),
  // support
  tickets: () => request<{ tickets: TicketRecord[] }>("GET", "/api/support"),
  openTicket: (body: { subject: string; category: TicketCategory; body: string }) =>
    request<{ ticket: TicketRecord }>("POST", "/api/support", body),
  replyTicket: (id: string, body: string) => request<{ ticket: TicketRecord }>("PATCH", "/api/support", { id, body }),
  closeTicket: (id: string) => request<{ ticket: TicketRecord }>("PATCH", "/api/support", { id, close: true }),
  // admin
  adminSettings: () => request<{ settings: SiteSettings }>("GET", "/api/admin/settings"),
  adminUpdateSettings: (
    patch: Partial<Pick<SiteSettings, "prompts" | "hiddenTemplates" | "hiddenPresets" | "banner" | "landing" | "faq">> & {
      flags?: Partial<SiteSettings["flags"]>;
      ai?: { dailyPerPlan?: Partial<SiteSettings["ai"]["dailyPerPlan"]>; globalDailyCap?: number | null };
      emails?: Partial<Record<EmailKind, EmailTemplate | null>>;
    },
  ) => request<{ settings: SiteSettings }>("PATCH", "/api/admin/settings", patch),
  adminAi: () => request<{ logs: AiLogRow[]; stats: AiStats }>("GET", "/api/admin/ai"),
  adminTickets: (status?: TicketStatus) =>
    request<{ tickets: TicketRecord[] }>("GET", `/api/admin/support${status ? `?status=${status}` : ""}`),
  adminReplyTicket: (id: string, body: string) => request<{ ticket: TicketRecord }>("POST", "/api/admin/support", { id, body }),
  adminTicketStatus: (id: string, status: TicketStatus) =>
    request<{ ticket: TicketRecord }>("PATCH", "/api/admin/support", { id, status }),
  adminShares: () => request<{ shares: AdminShareRow[] }>("GET", "/api/admin/shares"),
  adminRevokeShare: (id: string) => request<{ ok: true }>("POST", "/api/admin/shares", { id }),
  adminSystem: () => request<{ system: SystemInfo }>("GET", "/api/admin/system"),
  adminOverview: () => request<{ overview: AdminOverview }>("GET", "/api/admin/overview"),
  adminUsers: () => request<{ users: AdminUserRow[] }>("GET", "/api/admin/users"),
  adminUpdateUser: (
    id: string,
    patch: { emailVerified?: boolean; isAdmin?: boolean; plan?: PlanId; status?: "active" | "suspended" },
  ) =>
    request<{ users: AdminUserRow[] }>("PATCH", "/api/admin/users", { id, ...patch }),
  adminPlans: () => request<{ plans: PlanDef[] }>("GET", "/api/admin/plans"),
  adminUpdatePlan: (id: PlanId, patch: Partial<Omit<PlanDef, "id">>) =>
    request<{ plan: PlanDef }>("PATCH", "/api/admin/plans", { id, ...patch }),
  adminSetWorkspacePlan: (id: string, plan: PlanId) =>
    request<{ ok: true }>("PATCH", "/api/admin/workspaces", { id, plan }),
  adminWorkspaces: () => request<{ workspaces: AdminWorkspaceRow[] }>("GET", "/api/admin/workspaces"),
  adminWorkspace: (id: string) => request<{ detail: AdminWorkspaceDetail }>("GET", `/api/admin/workspaces?id=${encodeURIComponent(id)}`),
  adminUpdateWorkspace: (patch: {
    id: string;
    plan?: PlanId;
    status?: "active" | "suspended";
    reason?: string;
    limits?: Partial<PlanDef["limits"]> | null;
  }) => request<{ ok: true; detail: AdminWorkspaceDetail }>("PATCH", "/api/admin/workspaces", patch),
  adminUpgrades: (status?: UpgradeDTO["status"]) =>
    request<{ upgrades: AdminUpgradeRow[] }>("GET", `/api/admin/upgrades${status ? `?status=${status}` : ""}`),
  adminDecide: (id: string, approve: boolean, note?: string) =>
    request<{ upgrade: UpgradeDTO }>("POST", "/api/admin/upgrades", { id, approve, ...(note ? { note } : {}) }),
  adminAudit: (filter: { action?: string; actor?: string } = {}) => {
    const q = new URLSearchParams(Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1])));
    return request<{ entries: AuditRecord[] }>("GET", `/api/admin/audit${q.size ? `?${q}` : ""}`);
  },
  me: () => request<{ user: { id: string; email: string; name: string } | null }>("GET", "/api/auth"),
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout"),

  workspaces: () => request<{ workspaces: WorkspaceDTO[]; current: string }>("GET", "/api/workspaces"),
  createWorkspace: (name: string) => request<{ workspace: WorkspaceDTO }>("POST", "/api/workspaces", { name }),
  switchWorkspace: (id: string) => request<{ ok: true }>("POST", "/api/workspaces/current", { id }),
  renameWorkspace: (id: string, name: string) =>
    request<{ workspace: WorkspaceDTO }>("PATCH", `/api/workspaces/${encodeURIComponent(id)}`, { name }),

  listProjects: () => request<{ projects: ProjectSummary[] }>("GET", "/api/projects"),
  createProject: (body: {
    name: string;
    dialect?: Dialect;
    schema?: Schema;
    spec?: SpecExtras;
    positions?: Positions;
    template?: string;
  }) => request<{ project: ProjectDTO }>("POST", "/api/projects", body),
  updateProject: (
    id: string,
    body: { name?: string; schema?: Schema; spec?: SpecExtras; positions?: Positions; revision?: number },
  ) => request<{ project: ProjectDTO }>("PATCH", base(id), body),
  deleteProject: (id: string) => request<{ ok: true }>("DELETE", base(id)),
  duplicateProject: (id: string) => request<{ project: ProjectDTO }>("POST", `${base(id)}/duplicate`),

  draft: (id: string, message: string, focus?: string, module?: ModuleId) =>
    request<{ user: ChatMessage; assistant: ChatMessage; notice?: string }>("POST", `${base(id)}/ai/draft`, {
      message,
      focus,
      ...(module && module !== "database" ? { module } : {}),
    }),
  apply: (id: string, body: { ops: SpecOp[]; messageId?: string; revision?: number }) =>
    request<Committed>("POST", `${base(id)}/apply`, body),
  manual: (
    id: string,
    body: {
      label: string;
      ops?: SpecOp[];
      schema?: Schema;
      source?: Extract<VersionSource, "manual" | "import">;
      revision?: number;
    },
  ) => request<Committed>("POST", `${base(id)}/manual`, body),
  restore: (id: string, n: number, revision?: number) =>
    request<{ project: ProjectDTO; version: VersionDTO }>("POST", `${base(id)}/versions/${n}/restore`, { revision }),
  versions: (id: string) => request<{ versions: VersionDTO[] }>("GET", `${base(id)}/versions`),
  discardDraft: (id: string, messageId: string) =>
    request<{ message: ChatMessage }>("PATCH", `${base(id)}/messages/${encodeURIComponent(messageId)}`, {
      status: "discarded",
    }),
  clearMessages: (id: string) => request<{ ok: true }>("DELETE", `${base(id)}/messages`),

  shares: (id: string) => request<{ shares: ShareDTO[] }>("GET", `${base(id)}/shares`),
  createShare: (id: string, role: ShareRole) => request<{ share: ShareDTO }>("POST", `${base(id)}/shares`, { role }),
  revokeShare: (id: string, shareId: string) =>
    request<{ ok: true }>("DELETE", `${base(id)}/shares/${encodeURIComponent(shareId)}`),
  comments: (id: string) => request<{ comments: CommentDTO[] }>("GET", `${base(id)}/comments`),
  addComment: (id: string, body: { target: string | null; body: string }) =>
    request<{ comment: CommentDTO }>("POST", `${base(id)}/comments`, body),
  deleteComment: (id: string, commentId: string) =>
    request<{ ok: true }>("DELETE", `${base(id)}/comments/${encodeURIComponent(commentId)}`),
  githubPr: (
    id: string,
    body: {
      token: string;
      repo: string;
      base?: string;
      from: number | "empty";
      migrationsDir?: string;
      prismaPath?: string | null;
      rowCounts?: Record<string, number>;
    },
  ) =>
    request<{ pr: { url: string; number: number; branch: string; base: string }; files: string[] }>(
      "POST",
      `${base(id)}/github`,
      body,
    ),
};

const shareBase = (token: string) => `/api/share/${encodeURIComponent(token)}`;

/** Calls made from a share link (no project id, only the token). */
export const shareApi = {
  addComment: (token: string, body: { target: string | null; body: string; authorName?: string }) =>
    request<{ comment: CommentDTO }>("POST", `${shareBase(token)}/comments`, body),
  deleteComment: (token: string, commentId: string) =>
    request<{ ok: true }>("DELETE", `${shareBase(token)}/comments/${encodeURIComponent(commentId)}`),
};
