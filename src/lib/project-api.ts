import type { ModuleId } from "@/core/modules/common";
import type { OpWarning } from "@/core/ops/issues";
import type { SpecOp } from "@/core/ops/spec";
import type { Dialect, Schema } from "@/core/schema/types";
import type { ModuleStatus } from "@/core/spec/progress";
import type { SpecExtras } from "@/core/spec/types";
import type { ChatMessage } from "./chat-history";
import type { Positions } from "./graph";
import type { Version, VersionSource } from "./versions";

/** Browser-side client for the project API (shapes mirror src/server/projects/service.ts). */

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
  ) {
    super(message);
    this.name = "ApiError";
  }
}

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
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`);
  return data;
}

const base = (id: string) => `/api/projects/${encodeURIComponent(id)}`;

type Committed = { project: ProjectDTO; version: VersionDTO | null; warnings: OpWarning[] };

export const api = {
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
