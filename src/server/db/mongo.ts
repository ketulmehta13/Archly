import mongoose, { Schema as MSchema } from "mongoose";
import type { Model } from "mongoose";
import { mongoDbName } from "./mongo-target";
import { DuplicateKeyError } from "./types";
import type { Collection, Db, FindOptions } from "./types";

/**
 * MongoDB store via Mongoose. Records keep their app-generated id as `_id`.
 * The connection is cached on globalThis so dev hot reloads and serverless
 * invocations reuse it.
 */

const Mixed = MSchema.Types.Mixed;
const base = { _id: { type: String, required: true }, createdAt: { type: Number, required: true } };
const opts = { versionKey: false as const, minimize: false, strict: true };

const definitions = {
  User: new MSchema(
    {
      ...base,
      email: { type: String, required: true, unique: true },
      name: { type: String, required: true },
      passwordHash: { type: String, required: true },
      // Added later: optional, missing means verified / active / regular user.
      emailVerified: { type: Boolean },
      verifiedAt: { type: Number },
      role: { type: String },
      status: { type: String },
      onboardingPending: { type: Boolean },
      onboarding: { type: Mixed },
      lastLoginAt: { type: Number },
      sessionsRevokedBefore: { type: Number },
    },
    opts,
  ),
  Project: new MSchema(
    {
      ...base,
      ownerId: { type: String, required: true, index: true },
      workspaceId: { type: String, index: true },
      name: { type: String, required: true },
      dialect: { type: String, required: true },
      currentSchema: { type: Mixed, required: true },
      spec: { type: Mixed },
      positions: { type: Mixed, default: {} },
      currentVersion: { type: Number, required: true },
      latestVersion: { type: Number, required: true },
      redo: { type: [Number], default: [] },
      revision: { type: Number, required: true },
      updatedAt: { type: Number, required: true },
    },
    opts,
  ),
  Version: new MSchema(
    {
      ...base,
      projectId: { type: String, required: true },
      n: { type: Number, required: true },
      label: { type: String, required: true },
      source: { type: String, required: true },
      parent: { type: Number, default: null },
      schema: { type: Mixed, required: true },
      spec: { type: Mixed },
      module: { type: String },
      ops: { type: Mixed, default: [] },
      authorId: { type: String, default: null },
    },
    opts,
  ).index({ projectId: 1, n: 1 }, { unique: true }),
  ChatMessage: new MSchema(
    {
      ...base,
      projectId: { type: String, required: true, index: true },
      role: { type: String, required: true },
      module: { type: String },
      content: { type: String, default: "" },
      draft: { type: Mixed },
      error: { type: Mixed },
      provider: { type: String },
    },
    opts,
  ),
  Share: new MSchema(
    {
      ...base,
      projectId: { type: String, required: true, index: true },
      token: { type: String, required: true, unique: true },
      role: { type: String, required: true },
      createdBy: { type: String, required: true },
      revokedAt: { type: Number, default: null },
    },
    opts,
  ),
  Comment: new MSchema(
    {
      ...base,
      projectId: { type: String, required: true, index: true },
      authorId: { type: String, default: null },
      authorName: { type: String, required: true },
      target: { type: String, default: null },
      module: { type: String },
      body: { type: String, required: true },
    },
    opts,
  ),
  Counter: new MSchema({ ...base, count: { type: Number, required: true } }, opts),
  Token: new MSchema(
    {
      ...base,
      userId: { type: String, required: true, index: true },
      kind: { type: String, required: true },
      expiresAt: { type: Number, required: true },
    },
    opts,
  ),
  Workspace: new MSchema(
    {
      ...base,
      name: { type: String, required: true },
      ownerId: { type: String, required: true, index: true },
      personal: { type: Boolean, default: false },
      plan: { type: String },
      planSince: { type: Number },
      status: { type: String },
      limits: { type: Mixed },
      updatedAt: { type: Number, required: true },
    },
    opts,
  ),
  Member: new MSchema(
    {
      ...base,
      workspaceId: { type: String, required: true, index: true },
      userId: { type: String, required: true, index: true },
      role: { type: String, required: true },
    },
    opts,
  ).index({ workspaceId: 1, userId: 1 }, { unique: true }),
  Plan: new MSchema(
    {
      ...base,
      name: { type: String, required: true },
      tagline: { type: String, default: "" },
      priceMonthly: { type: Number, required: true },
      limits: { type: Mixed, required: true },
      features: { type: [String], default: [] },
      highlighted: { type: Boolean },
      active: { type: Boolean, default: true },
      updatedAt: { type: Number, required: true },
    },
    opts,
  ),
  Usage: new MSchema(
    {
      ...base,
      userId: { type: String, required: true, index: true },
      month: { type: String, required: true },
      aiRequests: { type: Number, required: true },
    },
    opts,
  ),
  Upgrade: new MSchema(
    {
      ...base,
      workspaceId: { type: String, required: true, index: true },
      userId: { type: String, required: true },
      fromPlan: { type: String, required: true },
      plan: { type: String, required: true },
      status: { type: String, required: true, index: true },
      note: { type: String, default: "" },
      paymentRef: { type: String, default: null },
      decidedBy: { type: String, default: null },
      decidedAt: { type: Number, default: null },
      decisionNote: { type: String },
    },
    opts,
  ),
  Invite: new MSchema(
    {
      ...base,
      workspaceId: { type: String, required: true, index: true },
      email: { type: String, required: true },
      role: { type: String, required: true },
      tokenHash: { type: String, required: true, unique: true },
      invitedBy: { type: String, required: true },
      expiresAt: { type: Number, required: true },
      acceptedAt: { type: Number, default: null },
    },
    opts,
  ),
  Audit: new MSchema(
    {
      ...base,
      actorId: { type: String, default: null },
      actorEmail: { type: String, required: true },
      action: { type: String, required: true, index: true },
      target: { type: String, required: true },
      detail: { type: String },
    },
    opts,
  ),
  Setting: new MSchema(
    {
      ...base,
      flags: { type: Mixed, default: {} },
      prompts: { type: Mixed, default: {} },
      hiddenTemplates: { type: [String], default: [] },
      hiddenPresets: { type: [String], default: [] },
      banner: { type: Mixed },
      landing: { type: Mixed },
      faq: { type: Mixed },
      ai: { type: Mixed },
      emails: { type: Mixed },
      activePrompts: { type: Mixed },
      updatedBy: { type: String, default: null },
      updatedAt: { type: Number, required: true },
    },
    opts,
  ),
  AiLog: new MSchema(
    {
      ...base,
      userId: { type: String, default: null, index: true },
      projectId: { type: String, default: null },
      kind: { type: String, required: true },
      module: { type: String, default: null },
      provider: { type: String, required: true },
      model: { type: String, required: true },
      ok: { type: Boolean, required: true },
      error: { type: String, default: null },
      latencyMs: { type: Number, required: true },
      inputTokens: { type: Number, default: 0 },
      outputTokens: { type: Number, default: 0 },
    },
    opts,
  ),
  Ticket: new MSchema(
    {
      ...base,
      userId: { type: String, required: true, index: true },
      email: { type: String, required: true },
      name: { type: String, default: "" },
      subject: { type: String, required: true },
      category: { type: String, required: true },
      status: { type: String, required: true, index: true },
      messages: { type: Mixed, default: [] },
      updatedAt: { type: Number, required: true },
    },
    opts,
  ),
  Session: new MSchema(
    {
      ...base,
      userId: { type: String, required: true, index: true },
      userAgent: { type: String, default: "" },
      ip: { type: String, default: "" },
      lastSeenAt: { type: Number, required: true },
      revokedAt: { type: Number, default: null },
    },
    opts,
  ),
  Feedback: new MSchema(
    {
      ...base,
      userId: { type: String, required: true, index: true },
      userEmail: { type: String, required: true },
      projectId: { type: String, required: true },
      messageId: { type: String, required: true },
      module: { type: String, required: true },
      rating: { type: String, required: true },
      note: { type: String, default: "" },
      request: { type: String, default: "" },
      reply: { type: String, default: "" },
      status: { type: String, required: true, index: true },
      resolvedBy: { type: String, default: null },
      resolvedAt: { type: Number, default: null },
    },
    opts,
  ),
  Submission: new MSchema(
    {
      ...base,
      userId: { type: String, required: true, index: true },
      userEmail: { type: String, required: true },
      projectId: { type: String, required: true },
      name: { type: String, required: true },
      description: { type: String, default: "" },
      dialect: { type: String, required: true },
      schema: { type: Mixed, required: true },
      spec: { type: Mixed, required: true },
      status: { type: String, required: true, index: true },
      decidedBy: { type: String, default: null },
      decidedAt: { type: Number, default: null },
      decisionNote: { type: String },
    },
    opts,
  ),
  PromptVersion: new MSchema(
    {
      ...base,
      module: { type: String, required: true, index: true },
      n: { type: Number, required: true },
      text: { type: String, default: "" },
      note: { type: String, default: "" },
      authorId: { type: String, required: true },
      authorEmail: { type: String, required: true },
    },
    opts,
  ).index({ module: 1, n: 1 }, { unique: true }),
};

type Row = { id: string };

const toQuery = (filter: object) => {
  const { id, ...rest } = filter as Row;
  return Object.fromEntries(
    Object.entries(id !== undefined ? { _id: id, ...rest } : rest).filter(([, v]) => v !== undefined),
  );
};

const fromDoc = <T>(doc: unknown): T => {
  const { _id, ...rest } = doc as { _id: string };
  return { id: _id, ...rest } as T;
};

function isDuplicate(e: unknown): string | null {
  const err = e as { code?: number; keyValue?: Record<string, unknown> };
  return err?.code === 11000 ? Object.keys(err.keyValue ?? { key: 1 })[0]! : null;
}

class MongoCollection<T extends Row> implements Collection<T> {
  constructor(private readonly model: Model<unknown>) {}

  async findOne(filter: Partial<T>) {
    const doc = await this.model.findOne(toQuery(filter)).lean();
    return doc ? fromDoc<T>(doc) : null;
  }

  async find(filter: Partial<T>, options: FindOptions<T> = {}) {
    let q = this.model.find(toQuery(filter));
    if (options.sort) q = q.sort({ [String(options.sort.field)]: options.sort.dir });
    if (options.limit !== undefined) q = q.limit(options.limit);
    return (await q.lean()).map((d) => fromDoc<T>(d));
  }

  count(filter: Partial<T>) {
    return this.model.countDocuments(toQuery(filter));
  }

  async insert(doc: T) {
    const { id, ...rest } = doc;
    try {
      await this.model.create({ _id: id, ...rest });
    } catch (e) {
      const key = isDuplicate(e);
      if (key) throw new DuplicateKeyError(key);
      throw e;
    }
    return doc;
  }

  async update(filter: Partial<T>, patch: Partial<T>) {
    const { id: _ignored, ...set } = patch as Row;
    void _ignored;
    try {
      const doc = await this.model
        .findOneAndUpdate(toQuery(filter), { $set: set }, { returnDocument: "after" })
        .lean();
      return doc ? fromDoc<T>(doc) : null;
    } catch (e) {
      const key = isDuplicate(e);
      if (key) throw new DuplicateKeyError(key);
      throw e;
    }
  }

  async deleteMany(filter: Partial<T>) {
    return (await this.model.deleteMany(toQuery(filter))).deletedCount ?? 0;
  }
}

const globalCache = globalThis as unknown as { __archlyMongo?: Promise<typeof mongoose> };

export async function createMongoDb(uri: string, env: Record<string, string | undefined> = {}): Promise<Db> {
  // Always name the database: a URI without one would otherwise land in "test".
  globalCache.__archlyMongo ??= mongoose.connect(uri, {
    dbName: mongoDbName(uri, env),
    serverSelectionTimeoutMS: 8000,
    maxPoolSize: 10,
  });
  try {
    await globalCache.__archlyMongo;
  } catch (e) {
    globalCache.__archlyMongo = undefined;
    throw e;
  }
  const model = (name: keyof typeof definitions) =>
    (mongoose.models[name] ?? mongoose.model(name, definitions[name])) as Model<unknown>;
  return {
    kind: "mongo",
    users: new MongoCollection(model("User")),
    projects: new MongoCollection(model("Project")),
    versions: new MongoCollection(model("Version")),
    messages: new MongoCollection(model("ChatMessage")),
    shares: new MongoCollection(model("Share")),
    comments: new MongoCollection(model("Comment")),
    counters: new MongoCollection(model("Counter")),
    workspaces: new MongoCollection(model("Workspace")),
    members: new MongoCollection(model("Member")),
    tokens: new MongoCollection(model("Token")),
    plans: new MongoCollection(model("Plan")),
    usage: new MongoCollection(model("Usage")),
    upgrades: new MongoCollection(model("Upgrade")),
    invites: new MongoCollection(model("Invite")),
    audit: new MongoCollection(model("Audit")),
    settings: new MongoCollection(model("Setting")),
    ailogs: new MongoCollection(model("AiLog")),
    tickets: new MongoCollection(model("Ticket")),
    sessions: new MongoCollection(model("Session")),
    feedback: new MongoCollection(model("Feedback")),
    submissions: new MongoCollection(model("Submission")),
    promptVersions: new MongoCollection(model("PromptVersion")),
  };
}
