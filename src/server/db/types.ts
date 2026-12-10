import type { OpError, OpWarning } from "@/core/ops/issues";
import type { Op } from "@/core/ops/types";
import type { Dialect, Schema } from "@/core/schema/types";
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
  name: string;
  dialect: Dialect;
  /** Working copy: autosaved edits land here without creating a version. */
  currentSchema: Schema;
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
  ops: Op[];
  authorId: string | null;
  createdAt: number;
}

export type DraftStatus = "pending" | "applied" | "discarded" | "superseded";

export interface ChatMessageRecord {
  id: string;
  projectId: string;
  role: "user" | "assistant";
  content: string;
  draft?: { ops: Op[]; warnings: OpWarning[]; status: DraftStatus; attempts: number };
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
  /** Optional anchor: a table / column id. */
  target: string | null;
  body: string;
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
