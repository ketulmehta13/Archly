import { randomBytes } from "node:crypto";
import { MODULE_IDS } from "@/core/modules/common";
import { DEFAULT_SETTINGS, FLAG_IDS, MAX_PROMPT_CHARS } from "@/core/site";
import type { AiLimits, FlagId, SiteSettings } from "@/core/site";
import { EMAIL_KINDS } from "@/core/emails";
import type { EmailKind, EmailTemplate } from "@/core/emails";
import { resolveProviderConfig } from "@/server/ai/config";
import { dailyCap } from "@/server/ai/budget";
import type { AiProvider, CompletionRequest } from "@/server/ai/types";
import { paymentProvider } from "@/server/billing/payments";
import type { AiLogRecord, Db, SettingsRecord, UserRecord } from "@/server/db/types";
import { emailEnabled } from "@/server/email";
import { HttpError } from "@/server/http";
import { audit } from "./audit";

/**
 * Site settings (flags, AI instructions, hidden templates and presets, banner,
 * landing copy), the AI call log, and the System page's facts.
 */

const SETTINGS_ID = "app";
const CACHE_MS = 5_000;
const cache = new WeakMap<Db, { at: number; value: SiteSettings }>();

function merge(record: SettingsRecord | null): SiteSettings {
  if (!record) return DEFAULT_SETTINGS;
  const flags = { ...DEFAULT_SETTINGS.flags };
  for (const f of FLAG_IDS) if (typeof record.flags?.[f] === "boolean") flags[f] = record.flags[f]!;
  return {
    flags,
    prompts: { ...(record.prompts ?? {}) },
    activePrompts: { ...(record.activePrompts ?? {}) },
    hiddenTemplates: record.hiddenTemplates ?? [],
    hiddenPresets: record.hiddenPresets ?? [],
    banner: { ...DEFAULT_SETTINGS.banner, ...(record.banner ?? {}) },
    landing: { ...DEFAULT_SETTINGS.landing, ...(record.landing ?? {}) },
    faq: record.faq ?? DEFAULT_SETTINGS.faq,
    ai: {
      dailyPerPlan: { ...DEFAULT_SETTINGS.ai.dailyPerPlan, ...(record.ai?.dailyPerPlan ?? {}) },
      globalDailyCap: record.ai?.globalDailyCap ?? null,
    },
    emails: { ...(record.emails ?? {}) },
    updatedBy: record.updatedBy ?? null,
    updatedAt: record.updatedAt ?? 0,
  };
}

/** The current settings, read at most every few seconds per process. Never throws: defaults on failure. */
export async function getSettings(db: Db, now = Date.now()): Promise<SiteSettings> {
  const hit = cache.get(db);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  try {
    const value = merge(await db.settings.findOne({ id: SETTINGS_ID }));
    cache.set(db, { at: now, value });
    return value;
  } catch (e) {
    console.error("[settings] read failed:", e instanceof Error ? e.message : e);
    return hit?.value ?? DEFAULT_SETTINGS;
  }
}

export type SettingsPatch = Partial<Omit<SiteSettings, "updatedBy" | "updatedAt" | "flags" | "ai" | "emails">> & {
  flags?: Partial<Record<FlagId, boolean>>;
  ai?: { dailyPerPlan?: Partial<AiLimits["dailyPerPlan"]>; globalDailyCap?: number | null };
  /** null resets that email to the built-in text. */
  emails?: Partial<Record<EmailKind, EmailTemplate | null>>;
};

export async function updateSettings(db: Db, admin: UserRecord, patch: SettingsPatch): Promise<SiteSettings> {
  const current = merge(await db.settings.findOne({ id: SETTINGS_ID }));
  const prompts = patch.prompts ? { ...current.prompts, ...patch.prompts } : current.prompts;
  for (const [module, text] of Object.entries(prompts)) {
    if (!(MODULE_IDS as readonly string[]).includes(module)) throw new HttpError(400, `Unknown module "${module}".`);
    if (text.length > MAX_PROMPT_CHARS) throw new HttpError(400, `Instructions are limited to ${MAX_PROMPT_CHARS} characters.`);
    if (!text.trim()) delete prompts[module];
  }
  const banner = patch.banner ?? current.banner;
  if (banner.href && !/^(\/(?!\/)|https:\/\/)/.test(banner.href))
    throw new HttpError(400, "The banner link must start with / or https://.");
  const faq = (patch.faq ?? current.faq).map((f) => ({ q: f.q.trim(), a: f.a.trim() }));
  if (faq.some((f) => !f.q || !f.a)) throw new HttpError(400, "Every FAQ entry needs a question and an answer.");
  const emails = { ...current.emails };
  for (const [kind, t] of Object.entries(patch.emails ?? {})) {
    if (!(EMAIL_KINDS as readonly string[]).includes(kind)) throw new HttpError(400, `Unknown email "${kind}".`);
    if (t === null || t === undefined) {
      delete emails[kind];
      continue;
    }
    if (!t.subject.trim() || !t.body.trim()) throw new HttpError(400, "An email needs a subject and a body.");
    emails[kind] = { subject: t.subject.trim(), body: t.body.trim() };
  }
  const now = Date.now();
  const next: SettingsRecord = {
    id: SETTINGS_ID,
    flags: { ...current.flags, ...(patch.flags ?? {}) },
    prompts,
    activePrompts: patch.activePrompts ? { ...current.activePrompts, ...patch.activePrompts } : current.activePrompts,
    hiddenTemplates: patch.hiddenTemplates ?? current.hiddenTemplates,
    hiddenPresets: patch.hiddenPresets ?? current.hiddenPresets,
    banner,
    landing: patch.landing ?? current.landing,
    faq,
    ai: patch.ai
      ? {
          dailyPerPlan: { ...current.ai.dailyPerPlan, ...(patch.ai.dailyPerPlan ?? {}) },
          globalDailyCap: patch.ai.globalDailyCap === undefined ? current.ai.globalDailyCap : patch.ai.globalDailyCap,
        }
      : current.ai,
    emails,
    updatedBy: admin.id,
    updatedAt: now,
    createdAt: now,
  };
  const { createdAt: _c, ...changes } = next;
  void _c;
  if (!(await db.settings.update({ id: SETTINGS_ID }, changes))) await db.settings.insert(next);
  cache.delete(db);
  await audit(db, admin, "settings.updated", "settings", Object.keys(patch).join(", "));
  return merge(next);
}

const FLAG_REFUSAL: Record<FlagId, { status: number; message: string }> = {
  signups: { status: 403, message: "New sign-ups are paused right now. Please try again later." },
  ai: { status: 503, message: "AI is paused by the administrators right now. You can keep editing by hand." },
  demoAi: { status: 503, message: "AI is off in the scratch editor. Create a free account to use it." },
  github: { status: 403, message: "GitHub export is turned off right now." },
  invites: { status: 403, message: "Invitations are turned off right now." },
};

/** Throws when an admin has switched the feature off. */
export async function assertFlag(db: Db, flag: FlagId): Promise<void> {
  if ((await getSettings(db)).flags[flag]) return;
  const { status, message } = FLAG_REFUSAL[flag];
  throw new HttpError(status, message, { code: "feature_off", flag });
}

/** The admin's extra instructions for a module's agent, if any. */
export async function promptFor(db: Db, module: string): Promise<string | undefined> {
  return (await getSettings(db)).prompts[module]?.trim() || undefined;
}

// ---------------------------------------------------------------- AI log

export interface AiLogContext {
  userId: string | null;
  projectId?: string | null;
  /** Used when the request itself doesn't say (ask / module drafts do). */
  kind: "draft" | "demo";
}

const aid = () => `ail_${randomBytes(9).toString("base64url")}`;

/** Wraps a provider so every completion (retries included) is written to the AI log. Logging never breaks a request. */
export function withAiLog(provider: AiProvider, db: Db, ctx: AiLogContext): AiProvider {
  return {
    name: provider.name,
    model: provider.model,
    async complete(req: CompletionRequest) {
      const started = Date.now();
      let tokens = { inputTokens: 0, outputTokens: 0 };
      const onUsage: CompletionRequest["onUsage"] = (u) => {
        tokens = { inputTokens: tokens.inputTokens + u.inputTokens, outputTokens: tokens.outputTokens + u.outputTokens };
        req.onUsage?.(u);
      };
      const module = req.context.module ?? null;
      const kind =
        ctx.kind === "demo" ? "demo" : req.context.task === "ask" ? "ask" : module && module !== "database" ? "module" : "draft";
      const write = (ok: boolean, error: string | null) => {
        const row: AiLogRecord = {
          id: aid(),
          userId: ctx.userId,
          projectId: ctx.projectId ?? null,
          kind,
          module,
          provider: provider.name,
          model: provider.model,
          ok,
          error: error ? error.slice(0, 300) : null,
          latencyMs: Date.now() - started,
          ...tokens,
          createdAt: Date.now(),
        };
        db.ailogs.insert(row).catch((e: unknown) => console.error("[ai-log] write failed:", e instanceof Error ? e.message : e));
      };
      try {
        const text = await provider.complete({ ...req, onUsage });
        write(true, null);
        return text;
      } catch (e) {
        write(false, e instanceof Error ? e.message : String(e));
        throw e;
      }
    },
  };
}

export interface AiLogRow extends AiLogRecord {
  userEmail: string | null;
}

export interface AiStats {
  last24h: { requests: number; errors: number; avgLatencyMs: number };
  month: { requests: number; inputTokens: number; outputTokens: number };
  byKind: Record<string, number>;
}

export async function listAiLogs(db: Db, limit = 500): Promise<{ logs: AiLogRow[]; stats: AiStats }> {
  const logs = await db.ailogs.find({}, { sort: { field: "createdAt", dir: -1 }, limit });
  const emails = new Map<string, string>();
  for (const id of new Set(logs.map((l) => l.userId).filter((x): x is string => Boolean(x)))) {
    const u = await db.users.findOne({ id });
    if (u) emails.set(id, u.email);
  }
  const now = Date.now();
  const day = logs.filter((l) => now - l.createdAt < 24 * 60 * 60_000);
  const monthStart = new Date(new Date(now).toISOString().slice(0, 7) + "-01T00:00:00Z").getTime();
  const month = logs.filter((l) => l.createdAt >= monthStart);
  const byKind: Record<string, number> = {};
  for (const l of month) byKind[l.kind] = (byKind[l.kind] ?? 0) + 1;
  return {
    logs: logs.map((l) => ({ ...l, userEmail: l.userId ? (emails.get(l.userId) ?? null) : null })),
    stats: {
      last24h: {
        requests: day.length,
        errors: day.filter((l) => !l.ok).length,
        avgLatencyMs: day.length ? Math.round(day.reduce((n, l) => n + l.latencyMs, 0) / day.length) : 0,
      },
      month: {
        requests: month.length,
        inputTokens: month.reduce((n, l) => n + l.inputTokens, 0),
        outputTokens: month.reduce((n, l) => n + l.outputTokens, 0),
      },
      byKind,
    },
  };
}

// ---------------------------------------------------------------- system

export interface SystemInfo {
  store: string;
  collections: Record<string, number>;
  ai: { provider: string; model: string; dailyCap: number; note: string };
  email: { enabled: boolean; from: string };
  payments: { provider: string; configured: boolean };
  runtime: { node: string; environment: string; region: string; commit: string; uptimeSeconds: number; baseUrl: string };
}

const COUNTED = ["users", "workspaces", "projects", "versions", "messages", "shares", "invites", "upgrades", "tickets", "ailogs", "audit"] as const;

export async function systemInfo(db: Db, store: string, env: Record<string, string | undefined> = process.env): Promise<SystemInfo> {
  const collections: Record<string, number> = {};
  for (const c of COUNTED) collections[c] = await db[c].count({});
  let ai: SystemInfo["ai"];
  try {
    const config = resolveProviderConfig(env);
    ai =
      config.kind === "mock"
        ? { provider: "mock", model: "offline", dailyCap: dailyCap(env), note: config.reason === "forced" ? "MOCK_AI is on" : "No API key: offline drafts" }
        : { provider: config.kind, model: config.model ?? "default", dailyCap: dailyCap(env), note: "API key set" };
  } catch (e) {
    ai = { provider: "none", model: "-", dailyCap: dailyCap(env), note: e instanceof Error ? e.message : "Not configured" };
  }
  return {
    store,
    collections,
    ai,
    email: { enabled: emailEnabled(env), from: emailEnabled(env) ? (env.EMAIL_FROM ?? "") : "" },
    payments: { provider: "razorpay", configured: paymentProvider(env).configured },
    runtime: {
      node: process.version,
      environment: env.VERCEL_ENV ?? env.NODE_ENV ?? "development",
      region: env.VERCEL_REGION ?? "local",
      commit: (env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) || "local",
      uptimeSeconds: Math.round(process.uptime()),
      baseUrl: env.APP_BASE_URL ?? "",
    },
  };
}


/** Settings for a page render: the built-in defaults if the database can't be reached (e.g. at build time). */
export async function pageSettings(): Promise<SiteSettings> {
  try {
    const { getDb } = await import("@/server/db");
    return await getSettings(await getDb());
  } catch {
    return DEFAULT_SETTINGS;
  }
}
