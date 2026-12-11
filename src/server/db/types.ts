import type { OpError, OpWarning } from "@/core/ops/issues";
import type { SpecOp } from "@/core/ops/spec";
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

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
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
export interface TokenRecord {
  id: string;
  userId: string;
  kind: TokenKind;
  expiresAt: number;
  createdAt: number;
}

/** A named counter, e.g. AI requests per UTC day for the global budget. */
export interface CounterRecord {
  id: string;
  createdAt: number;
  count: number;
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
