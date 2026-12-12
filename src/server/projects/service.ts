import { randomBytes } from "node:crypto";
import type { ModuleId } from "@/core/modules/common";
import type { OpWarning } from "@/core/ops/issues";
import { applySpecOps, batchModule } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { specHealth } from "@/core/spec/consistency";
import { migrateExtras } from "@/core/spec/migrate";
import type { ModuleStatus } from "@/core/spec/progress";
import { emptyExtras, joinSpec, splitSpec } from "@/core/spec/types";
import type { Spec, SpecExtras } from "@/core/spec/types";
import { validateSchema } from "@/core/schema/validate";
import { emptySchema } from "@/core/schema/types";
import type { Dialect, Schema } from "@/core/schema/types";
import { deepEqual } from "@/core/util";
import { draftLabel, toHistory } from "@/lib/chat-history";
import type { ChatMessage } from "@/lib/chat-history";
import type { Positions } from "@/lib/graph";
import type { VersionSource } from "@/lib/versions";
import { hasModuleAgent } from "@/core/modules/agents";
import { draftWithRetry } from "@/server/ai/draft";
import { assertProjectQuota } from "@/server/billing/service";
import { promptFor } from "@/server/admin/settings";
import { draftModule } from "@/server/ai/module-draft";
import type { AiProvider } from "@/server/ai/types";
import type {
  ChatMessageRecord,
  Db,
  DraftStatus,
  ProjectRecord,
  UserRecord,
  VersionRecord,
  WorkspaceRole,
} from "@/server/db/types";
import { HttpError } from "@/server/http";
import {
  can,
  projectAccess,
  requireWorkspace,
} from "@/server/workspaces/service";

/**
 * Project business logic. Every function takes the acting user and resolves
 * the project through `ownedProject` (edit access) or `viewableProject`
 * (read access), which check the user's role in the project's workspace on
 * every path (a project you can't see is indistinguishable from one that
 * doesn't exist).
 *
 * A project's spec is stored as `currentSchema` (the database module, where it
 * always was) plus `spec` (every other section). `projectSpec` joins them and
 * migrates projects saved before modules existed.
 *
 * Writes use optimistic concurrency: the project's `revision` is part of the
 * update filter, so two concurrent writers can't silently overwrite each other.
 */

export const newId = (prefix: string) =>
  `${prefix}_${randomBytes(12).toString("base64url")}`;

export interface ProjectDTO {
  id: string;
  name: string;
  dialect: Dialect;
  schema: Schema;
  /** Every spec section except the database (which is `schema`). */
  spec: SpecExtras;
  workspaceId: string | null;
  /** The caller's role in the project's workspace. */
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
  /** Blueprint health, 0–100 (see `specHealth`). */
  health: number;
  /** Status of each module, in stepper order. */
  modules: ModuleStatus[];
  pitch: string;
}

export interface VersionDTO {
  n: number;
  label: string;
  source: VersionSource;
  parent: number | null;
  createdAt: number;
  schema: Schema;
  spec: SpecExtras;
  module: ModuleId | "mixed" | null;
  ops: SpecOp[];
}

/** Spec sections stored beside the schema, migrated for records saved before modules existed. */
export const extrasOf = (r: { spec?: SpecExtras }): SpecExtras =>
  r.spec ? migrateExtras(r.spec).value : emptyExtras();

/** The project's full spec (working copy). */
export const projectSpec = (p: ProjectRecord): Spec =>
  joinSpec(p.currentSchema, extrasOf(p));

export const toProjectDTO = (
  p: ProjectRecord,
  role: WorkspaceRole = "owner",
): ProjectDTO => ({
  id: p.id,
  name: p.name,
  dialect: p.dialect,
  schema: p.currentSchema,
  spec: extrasOf(p),
  workspaceId: p.workspaceId ?? null,
  role,
  positions: p.positions,
  currentVersion: p.currentVersion,
  latestVersion: p.latestVersion,
  revision: p.revision,
  canRedo: p.redo.length > 0,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

const toSummary = (p: ProjectRecord): ProjectSummary => {
  const spec = projectSpec(p);
  const health = specHealth(spec);
  return {
    id: p.id,
    name: p.name,
    dialect: p.dialect,
    tables: p.currentSchema.tables.length,
    relations: p.currentSchema.relations.length,
    currentVersion: p.currentVersion,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    health: health.score,
    modules: health.modules.map((m) => m.status),
    pitch: spec.requirements.pitch,
  };
};

export const toVersionDTO = (v: VersionRecord): VersionDTO => ({
  n: v.n,
  label: v.label,
  source: v.source,
  parent: v.parent,
  createdAt: v.createdAt,
  schema: v.schema,
  spec: extrasOf(v),
  module: v.module ?? null,
  ops: v.ops,
});

export const toMessageDTO = (m: ChatMessageRecord): ChatMessage => ({
  id: m.id,
  role: m.role,
  content: m.content,
  createdAt: m.createdAt,
  ...(m.draft ? { draft: m.draft } : {}),
  ...(m.error ? { error: m.error } : {}),
  ...(m.provider ? { provider: m.provider } : {}),
  ...(m.module ? { module: m.module } : {}),
});

const MAX_PROJECTS_PER_WORKSPACE = 200;
const CONFLICT =
  "This project was changed elsewhere (another tab or device). Reload to get the latest version.";

function assertValidSchema(schema: Schema) {
  const issues = validateSchema(schema);
  if (issues.length)
    throw new HttpError(
      400,
      `The schema is invalid: ${issues[0]!.message}`,
      issues.slice(0, 10).map((i) => i.message),
    );
}

const cleanName = (name: string) =>
  name.trim().replace(/\s+/g, " ").slice(0, 80) || "Untitled schema";

/** The project, if the user may change it (editor or owner of its workspace); otherwise 404 / 403. */
export async function ownedProject(
  db: Db,
  userId: string,
  id: string,
): Promise<ProjectRecord> {
  return (await projectAccess(db, userId, id, "edit")).project;
}

/** The project and the user's role, if the user may at least view it. */
export async function viewableProject(
  db: Db,
  userId: string,
  id: string,
): Promise<{ project: ProjectRecord; role: WorkspaceRole }> {
  return projectAccess(db, userId, id, "view");
}

function checkRevision(project: ProjectRecord, expected: number | undefined) {
  if (expected !== undefined && expected !== project.revision)
    throw new HttpError(409, CONFLICT, { revision: project.revision });
}

/** Writes `patch` only if nobody else wrote since `project` was read. */
async function write(
  db: Db,
  project: ProjectRecord,
  patch: Partial<ProjectRecord>,
): Promise<ProjectRecord> {
  const next = await db.projects.update(
    { id: project.id, ownerId: project.ownerId, revision: project.revision },
    { ...patch, revision: project.revision + 1, updatedAt: Date.now() },
  );
  if (!next) throw new HttpError(409, CONFLICT);
  return next;
}

async function addVersion(
  db: Db,
  project: ProjectRecord,
  user: UserRecord,
  entry: {
    schema: Schema;
    spec: SpecExtras;
    label: string;
    source: VersionSource;
    ops?: SpecOp[];
    parent: number | null;
    module?: ModuleId | "mixed" | null;
  },
): Promise<{ project: ProjectRecord; version: VersionRecord }> {
  const n = project.latestVersion + 1;
  // Claim the version number first (atomic via the revision filter), then store it.
  const updated = await write(db, project, {
    currentSchema: entry.schema,
    spec: entry.spec,
    dialect: entry.schema.dialect,
    currentVersion: n,
    latestVersion: n,
    redo: [],
  });
  const version: VersionRecord = {
    id: newId("ver"),
    projectId: project.id,
    n,
    label: entry.label.trim().slice(0, 120) || `Version ${n}`,
    source: entry.source,
    parent: entry.parent,
    schema: entry.schema,
    spec: entry.spec,
    ...(entry.module ? { module: entry.module } : {}),
    ops: entry.ops ?? [],
    authorId: user.id,
    createdAt: Date.now(),
  };
  await db.versions.insert(version);
  return { project: updated, version };
}

export async function createProject(
  db: Db,
  user: UserRecord,
  input: {
    name: string;
    workspaceId: string;
    dialect?: Dialect;
    schema?: Schema;
    spec?: SpecExtras;
    positions?: Positions;
    label?: string;
  },
): Promise<ProjectRecord> {
  const { workspace } = await requireWorkspace(db, user.id, input.workspaceId, "edit");
  await assertProjectQuota(db, workspace);
  if (
    (await db.projects.count({ workspaceId: input.workspaceId })) >=
    MAX_PROJECTS_PER_WORKSPACE
  )
    throw new HttpError(
      403,
      `A workspace can have at most ${MAX_PROJECTS_PER_WORKSPACE} projects.`,
    );
  const schema = input.schema ?? emptySchema(input.dialect ?? "postgres");
  assertValidSchema(schema);
  const spec = input.spec ?? emptyExtras();
  const now = Date.now();
  const project: ProjectRecord = {
    id: newId("prj"),
    ownerId: user.id,
    workspaceId: input.workspaceId,
    name: cleanName(input.name),
    dialect: schema.dialect,
    currentSchema: schema,
    spec,
    positions: input.positions ?? {},
    currentVersion: 1,
    latestVersion: 1,
    redo: [],
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
  await db.projects.insert(project);
  await db.versions.insert({
    id: newId("ver"),
    projectId: project.id,
    n: 1,
    label: input.label ?? "Starting point",
    source: "initial",
    parent: null,
    schema,
    spec,
    ops: [],
    authorId: user.id,
    createdAt: now,
  });
  return project;
}

export async function listProjects(
  db: Db,
  userId: string,
  workspaceId: string,
): Promise<ProjectSummary[]> {
  await requireWorkspace(db, userId, workspaceId, "view");
  const rows = await db.projects.find(
    { workspaceId },
    {
      sort: { field: "updatedAt", dir: -1 },
      limit: MAX_PROJECTS_PER_WORKSPACE,
    },
  );
  return rows.map(toSummary);
}

/** Autosave: name, working-copy schema, other spec sections and canvas positions (no version is created). */
export async function updateProject(
  db: Db,
  userId: string,
  id: string,
  patch: {
    name?: string;
    schema?: Schema;
    spec?: SpecExtras;
    positions?: Positions;
    revision?: number;
  },
): Promise<ProjectRecord> {
  const project = await ownedProject(db, userId, id);
  checkRevision(project, patch.revision);
  const next: Partial<ProjectRecord> = {};
  if (patch.name !== undefined) next.name = cleanName(patch.name);
  if (patch.positions !== undefined) next.positions = patch.positions;
  if (patch.schema !== undefined) {
    assertValidSchema(patch.schema);
    if (!deepEqual(patch.schema, project.currentSchema)) {
      next.currentSchema = patch.schema;
      next.dialect = patch.schema.dialect;
      next.redo = [];
    }
  }
  if (patch.spec !== undefined && !deepEqual(patch.spec, extrasOf(project))) {
    next.spec = patch.spec;
    next.redo = [];
  }
  if (Object.keys(next).length === 0) return project;
  return write(db, project, next);
}

export async function deleteProject(
  db: Db,
  userId: string,
  id: string,
): Promise<void> {
  const { project, role } = await projectAccess(db, userId, id, "edit");
  // Editors may delete their own projects; anything else needs the workspace owner.
  if (project.ownerId !== userId && !can(role, "manage"))
    throw new HttpError(
      403,
      "Only the workspace owner or the project's creator can delete it.",
    );
  await db.projects.deleteMany({ id: project.id });
  await Promise.all([
    db.versions.deleteMany({ projectId: project.id }),
    db.messages.deleteMany({ projectId: project.id }),
    db.shares.deleteMany({ projectId: project.id }),
    db.comments.deleteMany({ projectId: project.id }),
  ]);
}

export async function duplicateProject(
  db: Db,
  user: UserRecord,
  id: string,
): Promise<ProjectRecord> {
  const source = await ownedProject(db, user.id, id);
  return createProject(db, user, {
    name: `${source.name} (copy)`.slice(0, 80),
    workspaceId: source.workspaceId!,
    schema: source.currentSchema,
    spec: extrasOf(source),
    positions: source.positions,
    label: `Duplicated from ${source.name}`.slice(0, 120),
  });
}

export type ChangeInput =
  | { kind: "ops"; ops: SpecOp[] }
  | { kind: "schema"; schema: Schema }
  | { kind: "spec"; spec: Spec }
  | { kind: "checkpoint" };

/**
 * Applies a change to the working copy and records it as a new version.
 * A checkpoint with nothing new since the current version returns `version: null`.
 */
export async function commitChange(
  db: Db,
  user: UserRecord,
  id: string,
  change: ChangeInput,
  meta: {
    label: string;
    source: VersionSource;
    revision?: number;
    messageId?: string;
  },
): Promise<{
  project: ProjectRecord;
  version: VersionRecord | null;
  warnings: OpWarning[];
}> {
  const project = await ownedProject(db, user.id, id);
  checkRevision(project, meta.revision);

  let schema = project.currentSchema;
  let extras = extrasOf(project);
  let warnings: OpWarning[] = [];
  let ops: SpecOp[] = [];
  let module: ModuleId | "mixed" | null = null;
  if (change.kind === "ops") {
    if (change.ops.length === 0)
      throw new HttpError(400, "No changes to apply.");
    const r = applySpecOps(joinSpec(schema, extras), change.ops);
    if (!r.ok)
      throw new HttpError(
        422,
        `These changes don't apply to the current project: ${r.errors[0]?.message ?? "invalid"}`,
        r.errors,
      );
    ({ schema, extras } = splitSpec(r.spec));
    warnings = r.warnings;
    ops = change.ops;
    module = batchModule(change.ops);
  } else if (change.kind === "schema") {
    assertValidSchema(change.schema);
    schema = change.schema;
    module = "database";
  } else if (change.kind === "spec") {
    assertValidSchema(change.spec.database);
    ({ schema, extras } = splitSpec(change.spec));
    module = "mixed";
  }

  const base = await db.versions.findOne({
    projectId: project.id,
    n: project.currentVersion,
  });
  if (
    change.kind === "checkpoint" &&
    base &&
    deepEqual(base.schema, schema) &&
    deepEqual(extrasOf(base), extras)
  )
    return { project, version: null, warnings };

  const result = await addVersion(db, project, user, {
    schema,
    spec: extras,
    label: meta.label,
    source: meta.source,
    ops,
    parent: project.currentVersion,
    module,
  });
  if (meta.messageId) {
    const msg = await db.messages.findOne({
      id: meta.messageId,
      projectId: project.id,
    });
    if (msg?.draft)
      await db.messages.update(
        { id: msg.id, projectId: project.id },
        { draft: { ...msg.draft, status: "applied" } },
      );
  }
  return { ...result, warnings };
}

export async function restoreVersion(
  db: Db,
  user: UserRecord,
  id: string,
  n: number,
  revision?: number,
): Promise<{ project: ProjectRecord; version: VersionRecord }> {
  const project = await ownedProject(db, user.id, id);
  checkRevision(project, revision);
  const v = await db.versions.findOne({ projectId: project.id, n });
  if (!v) throw new HttpError(404, `Version ${n} not found.`);
  return addVersion(db, project, user, {
    schema: v.schema,
    spec: extrasOf(v),
    label: `Restored v${n}: ${v.label}`,
    source: "restore",
    parent: project.currentVersion,
  });
}

/**
 * Undo: discards unsaved working-copy edits if there are any; otherwise
 * moves back to the parent of the current version. Redo walks forward again
 * until a new change is made.
 */
export async function undo(
  db: Db,
  userId: string,
  id: string,
  revision?: number,
): Promise<ProjectRecord> {
  const project = await ownedProject(db, userId, id);
  checkRevision(project, revision);
  const current = await db.versions.findOne({
    projectId: project.id,
    n: project.currentVersion,
  });
  if (
    current &&
    (!deepEqual(current.schema, project.currentSchema) ||
      !deepEqual(extrasOf(current), extrasOf(project)))
  )
    return write(db, project, {
      currentSchema: current.schema,
      spec: extrasOf(current),
      dialect: current.schema.dialect,
    });
  if (current?.parent == null) throw new HttpError(409, "Nothing to undo.");
  const parent = await db.versions.findOne({
    projectId: project.id,
    n: current.parent,
  });
  if (!parent) throw new HttpError(409, "Nothing to undo.");
  return write(db, project, {
    currentSchema: parent.schema,
    spec: extrasOf(parent),
    dialect: parent.schema.dialect,
    currentVersion: parent.n,
    redo: [...project.redo, current.n],
  });
}

export async function redo(
  db: Db,
  userId: string,
  id: string,
  revision?: number,
): Promise<ProjectRecord> {
  const project = await ownedProject(db, userId, id);
  checkRevision(project, revision);
  const n = project.redo.at(-1);
  const v =
    n === undefined
      ? null
      : await db.versions.findOne({ projectId: project.id, n });
  if (!v) throw new HttpError(409, "Nothing to redo.");
  return write(db, project, {
    currentSchema: v.schema,
    spec: extrasOf(v),
    dialect: v.schema.dialect,
    currentVersion: v.n,
    redo: project.redo.slice(0, -1),
  });
}

export async function listVersions(
  db: Db,
  userId: string,
  id: string,
  limit = 100,
): Promise<VersionRecord[]> {
  const { project } = await viewableProject(db, userId, id);
  const rows = await db.versions.find(
    { projectId: project.id },
    { sort: { field: "n", dir: -1 }, limit },
  );
  return rows.reverse();
}

/** A version's schema, or the working copy for "current". */
export async function schemaAt(
  db: Db,
  project: ProjectRecord,
  ref: number | "current",
): Promise<Schema> {
  if (ref === "current") return project.currentSchema;
  const v = await db.versions.findOne({ projectId: project.id, n: ref });
  if (!v) throw new HttpError(404, `Version ${ref} not found.`);
  return v.schema;
}

export async function listMessages(
  db: Db,
  userId: string,
  id: string,
  limit = 100,
): Promise<ChatMessageRecord[]> {
  const { project } = await viewableProject(db, userId, id);
  const rows = await db.messages.find(
    { projectId: project.id },
    { sort: { field: "createdAt", dir: -1 }, limit },
  );
  return rows.reverse();
}

export async function clearMessages(
  db: Db,
  userId: string,
  id: string,
): Promise<void> {
  const project = await ownedProject(db, userId, id);
  await db.messages.deleteMany({ projectId: project.id });
}

export async function setMessageStatus(
  db: Db,
  userId: string,
  id: string,
  messageId: string,
  status: DraftStatus,
): Promise<ChatMessageRecord> {
  const project = await ownedProject(db, userId, id);
  const m = await db.messages.findOne({ id: messageId, projectId: project.id });
  if (!m?.draft) throw new HttpError(404, "Draft not found.");
  return (
    (await db.messages.update(
      { id: m.id, projectId: project.id },
      { draft: { ...m.draft, status } },
    )) ?? m
  );
}

/**
 * Drafts changes for a project from a chat message. The draft is validated
 * (with retries) against the stored working copy but NOT applied; both the
 * request and the reply are stored as chat messages.
 */
export async function draftForProject(
  db: Db,
  user: UserRecord,
  id: string,
  message: string,
  provider: AiProvider,
  signal?: AbortSignal,
  focus?: string,
  module: ModuleId = "database",
): Promise<{ user: ChatMessage; assistant: ChatMessage }> {
  const project = await ownedProject(db, user.id, id);
  if (!hasModuleAgent(module))
    throw new HttpError(400, `The ${module} module has no AI agent.`);
  if (focus && !project.currentSchema.tables.some((t) => t.name === focus))
    throw new HttpError(400, `Table '${focus}' is not in the schema.`);
  // Each module has its own conversation; old messages without a module are database chat.
  const sameModule = (m: ChatMessageRecord) =>
    (m.module ?? "database") === module;
  const recent = (
    await db.messages.find(
      { projectId: project.id },
      { sort: { field: "createdAt", dir: -1 }, limit: 60 },
    )
  )
    .filter(sameModule)
    .slice(0, 30);
  recent.reverse();
  const history = toHistory(recent.map(toMessageDTO));
  // The admin's extra instructions for this module's agent (prompt manager), if any.
  const instructions = await promptFor(db, module);

  const result =
    module === "database"
      ? await draftWithRetry({
          provider,
          schema: project.currentSchema,
          request: message,
          history,
          focus,
          signal,
          instructions,
          // The requirements travel with every database draft, not in the visible message.
          requirements: projectSpec(project).requirements,
        })
      : await draftModule({
          provider,
          module,
          spec: projectSpec(project),
          request: message,
          history,
          signal,
          instructions,
        });

  const now = Date.now();
  const userMsg: ChatMessageRecord = {
    id: newId("msg"),
    projectId: project.id,
    role: "user",
    content: message,
    createdAt: now,
    ...(module !== "database" ? { module } : {}),
  };
  const assistant: ChatMessageRecord = {
    id: newId("msg"),
    projectId: project.id,
    role: "assistant",
    content: result.reply ?? "",
    createdAt: now + 1,
    provider: provider.name,
    ...(module !== "database" ? { module } : {}),
  };
  if (!result.ok)
    assistant.error = {
      message: `The AI could not produce valid changes after ${result.attempts.length} attempts.`,
      errors: result.errors,
    };
  else if (result.ops.length)
    assistant.draft = {
      ops: result.ops,
      warnings: result.warnings,
      status: "pending",
      attempts: result.attempts.length,
    };

  if (assistant.draft)
    for (const m of recent)
      if (m.draft?.status === "pending")
        await db.messages.update(
          { id: m.id, projectId: project.id },
          { draft: { ...m.draft, status: "superseded" } },
        );
  await db.messages.insert(userMsg);
  await db.messages.insert(assistant);
  return { user: toMessageDTO(userMsg), assistant: toMessageDTO(assistant) };
}

/** Label for applying a stored draft: "AI: <the request that produced it>". */
export async function labelForDraft(
  db: Db,
  projectId: string,
  messageId: string | undefined,
): Promise<string> {
  if (!messageId) return draftLabel(undefined);
  const msg = await db.messages.findOne({ id: messageId, projectId });
  if (!msg) return draftLabel(undefined);
  const before = await db.messages.find(
    { projectId, role: "user" },
    { sort: { field: "createdAt", dir: -1 }, limit: 50 },
  );
  return draftLabel(before.find((m) => m.createdAt <= msg.createdAt)?.content);
}
