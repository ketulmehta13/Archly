import { DuplicateKeyError } from "@/server/db/types";
import type { Db } from "@/server/db/types";
import type { RateLimiter } from "@/server/rate-limit";
import { createMockProvider } from "./mock";
import type { AiProvider } from "./types";

/**
 * AI cost protection for the public demo. On top of the hard per-minute
 * limits in each route:
 *  - each client (IP or user) gets a daily quota of real-model requests;
 *  - all clients together get a global daily cap (AI_DAILY_CAP), counted in
 *    the database so it holds across serverless instances.
 * Past either limit the request is answered by the offline mock drafter, with
 * a notice the UI shows, instead of failing.
 */

export const DEFAULT_DAILY_CAP = 500;

export const BUDGET_NOTICES = {
  client:
    "You've used today's AI requests, so this answer comes from DraftDB's offline drafter, which handles simpler requests. The AI model is available again tomorrow.",
  global:
    "The demo's AI budget for today is used up, so this answer comes from DraftDB's offline drafter, which handles simpler requests. The AI model is available again tomorrow (UTC).",
} as const;

/** AI_DAILY_CAP: real-model requests per UTC day across all users; 0 sends everything to the mock. */
export function dailyCap(env: Record<string, string | undefined> = process.env): number {
  const raw = env.AI_DAILY_CAP?.trim();
  if (!raw) return DEFAULT_DAILY_CAP;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_DAILY_CAP;
}

/**
 * Takes one request from today's global budget. The increment is a
 * compare-and-swap on the stored count, so concurrent requests on different
 * instances cannot both take the last slot.
 */
export async function takeDailyBudget(db: Db, cap: number, now = Date.now()): Promise<boolean> {
  if (cap <= 0) return false;
  const id = `ai-requests:${new Date(now).toISOString().slice(0, 10)}`;
  for (let attempt = 0; attempt < 8; attempt++) {
    const counter = await db.counters.findOne({ id });
    if (!counter) {
      try {
        await db.counters.insert({ id, createdAt: now, count: 1 });
        return true;
      } catch (e) {
        if (e instanceof DuplicateKeyError) continue;
        throw e;
      }
    }
    if (counter.count >= cap) return false;
    if (await db.counters.update({ id, count: counter.count }, { count: counter.count + 1 })) return true;
  }
  return false; // heavy contention: treat the budget as spent rather than overspend
}

export interface BudgetedProvider {
  provider: AiProvider;
  /** Set when the request was downgraded to the mock; shown to the user. */
  notice?: string;
}

/**
 * Picks the provider for one request: the configured one while the client's
 * daily quota and the global cap allow it, otherwise the mock with a notice.
 * A mock that is already configured passes through untouched.
 */
export async function budgetedProvider(opts: {
  provider: AiProvider;
  perDay: RateLimiter;
  key: string;
  getDb: () => Promise<Db>;
  env?: Record<string, string | undefined>;
}): Promise<BudgetedProvider> {
  if (opts.provider.name === "mock") return { provider: opts.provider };
  if (!opts.perDay.check(opts.key).ok) return { provider: createMockProvider(), notice: BUDGET_NOTICES.client };
  let ok: boolean;
  try {
    ok = await takeDailyBudget(await opts.getDb(), dailyCap(opts.env));
  } catch (e) {
    // Fail closed: without the shared counter the cap cannot be enforced.
    console.error("[ai] budget check failed:", e instanceof Error ? e.message : e);
    ok = false;
  }
  return ok ? { provider: opts.provider } : { provider: createMockProvider(), notice: BUDGET_NOTICES.global };
}
