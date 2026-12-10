import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as anonymousDraft } from "@/app/api/ai/draft/route";
import { emptySchema } from "@/core/schema/types";
import { BUDGET_NOTICES, budgetedProvider, dailyCap, DEFAULT_DAILY_CAP, takeDailyBudget } from "@/server/ai/budget";
import type { AiProvider } from "@/server/ai/types";
import { setDbForTests } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import type { Db } from "@/server/db/types";
import { createRateLimiter } from "@/server/rate-limit";

const fakeProvider: AiProvider = {
  name: "gemini",
  model: "fake",
  complete: () => Promise.reject(new Error("must not be called")),
};

let db: Db;
beforeEach(async () => {
  db = await createMemoryDb();
});

describe("dailyCap", () => {
  it("reads AI_DAILY_CAP and falls back to the default", () => {
    expect(dailyCap({})).toBe(DEFAULT_DAILY_CAP);
    expect(dailyCap({ AI_DAILY_CAP: "25" })).toBe(25);
    expect(dailyCap({ AI_DAILY_CAP: "0" })).toBe(0);
    expect(dailyCap({ AI_DAILY_CAP: "-3" })).toBe(DEFAULT_DAILY_CAP);
    expect(dailyCap({ AI_DAILY_CAP: "lots" })).toBe(DEFAULT_DAILY_CAP);
  });
});

describe("takeDailyBudget", () => {
  const day1 = Date.UTC(2026, 11, 10, 12);
  const day2 = Date.UTC(2026, 11, 11, 0, 30);

  it("allows up to the cap per UTC day", async () => {
    expect(await takeDailyBudget(db, 2, day1)).toBe(true);
    expect(await takeDailyBudget(db, 2, day1)).toBe(true);
    expect(await takeDailyBudget(db, 2, day1)).toBe(false);
    expect(await takeDailyBudget(db, 2, day2)).toBe(true);
  });

  it("never allows anything with a cap of 0", async () => {
    expect(await takeDailyBudget(db, 0, day1)).toBe(false);
  });

  it("does not overspend under concurrent requests", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => takeDailyBudget(db, 5, day1)));
    expect(results.filter(Boolean).length).toBeLessThanOrEqual(5);
    expect((await db.counters.findOne({ id: "ai-requests:2026-12-10" }))?.count).toBeLessThanOrEqual(5);
  });
});

describe("budgetedProvider", () => {
  it("passes a configured mock through", async () => {
    const mock = { ...fakeProvider, name: "mock" as const };
    const r = await budgetedProvider({ provider: mock, perDay: createRateLimiter({ limit: 0, windowMs: 1000 }), key: "a", getDb: async () => db });
    expect(r).toEqual({ provider: mock });
  });

  it("falls back to the mock past the client's daily quota", async () => {
    const perDay = createRateLimiter({ limit: 1, windowMs: 60_000 });
    const opts = { provider: fakeProvider, perDay, key: "1.2.3.4", getDb: async () => db, env: {} };
    expect((await budgetedProvider(opts)).provider).toBe(fakeProvider);
    const second = await budgetedProvider(opts);
    expect(second.provider.name).toBe("mock");
    expect(second.notice).toBe(BUDGET_NOTICES.client);
  });

  it("falls back to the mock past the global cap, for every client", async () => {
    const perDay = createRateLimiter({ limit: 100, windowMs: 60_000 });
    const env = { AI_DAILY_CAP: "1" };
    const a = await budgetedProvider({ provider: fakeProvider, perDay, key: "a", getDb: async () => db, env });
    const b = await budgetedProvider({ provider: fakeProvider, perDay, key: "b", getDb: async () => db, env });
    expect(a.provider).toBe(fakeProvider);
    expect(b.provider.name).toBe("mock");
    expect(b.notice).toBe(BUDGET_NOTICES.global);
  });

  it("fails closed when the counter cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const perDay = createRateLimiter({ limit: 100, windowMs: 60_000 });
    const r = await budgetedProvider({
      provider: fakeProvider,
      perDay,
      key: "a",
      getDb: () => Promise.reject(new Error("db down")),
    });
    expect(r.provider.name).toBe("mock");
    expect(r.notice).toBe(BUDGET_NOTICES.global);
  });
});

describe("POST /api/ai/draft with the budget spent", () => {
  beforeEach(() => {
    setDbForTests(db);
    vi.stubEnv("MOCK_AI", "0");
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "test-key-never-used");
    vi.stubEnv("AI_DAILY_CAP", "0");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setDbForTests(null);
  });

  it("answers with the offline drafter and says why", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await anonymousDraft(
      new Request("http://localhost/api/ai/draft", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
        body: JSON.stringify({ schema: emptySchema("postgres"), message: "create a users table with email" }),
      }),
    );
    const body = (await res.json()) as { provider: string; notice?: string; ok: boolean };
    expect(body.provider).toBe("mock");
    expect(body.notice).toBe(BUDGET_NOTICES.global);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
