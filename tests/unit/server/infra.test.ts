import { describe, expect, it } from "vitest";
import { resolveProviderConfig } from "@/server/ai/config";
import { extractJson } from "@/server/ai/json";
import { buildSystemPrompt, draftJsonSchema } from "@/server/ai/prompt";
import { AiConfigError } from "@/server/ai/types";
import { OP_KINDS } from "@/core/ops/types";
import { createRateLimiter } from "@/server/rate-limit";

describe("extractJson", () => {
  it("parses plain, fenced and embedded JSON", () => {
    expect(extractJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ ok: true, value: { a: 1 } });
    expect(extractJson('Here: {"a":1} done')).toEqual({ ok: true, value: { a: 1 } });
  });
  it("reports unparseable output", () => {
    expect(extractJson("").ok).toBe(false);
    const r = extractJson("{oops");
    expect(r.ok).toBe(false);
  });
});

describe("resolveProviderConfig", () => {
  it("forces the mock with MOCK_AI", () => {
    expect(resolveProviderConfig({ MOCK_AI: "1", ANTHROPIC_API_KEY: "k" })).toEqual({ kind: "mock", reason: "forced" });
  });
  it("picks the provider whose key is set", () => {
    expect(resolveProviderConfig({ ANTHROPIC_API_KEY: "a" })).toMatchObject({ kind: "anthropic", apiKey: "a" });
    expect(resolveProviderConfig({ GEMINI_API_KEY: "g", AI_MODEL: "m" })).toMatchObject({
      kind: "gemini",
      model: "m",
    });
    expect(resolveProviderConfig({ AI_PROVIDER: "gemini", ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" }).kind).toBe(
      "gemini",
    );
  });
  it("falls back to the mock in development only", () => {
    expect(resolveProviderConfig({ NODE_ENV: "development" })).toEqual({ kind: "mock", reason: "no-key-dev" });
    expect(() => resolveProviderConfig({ NODE_ENV: "production" })).toThrow(AiConfigError);
    expect(() => resolveProviderConfig({ NODE_ENV: "production", AI_PROVIDER: "anthropic" })).toThrow(/key/);
  });
  it("rejects unknown providers", () => {
    expect(() => resolveProviderConfig({ AI_PROVIDER: "llama" })).toThrow(/Unknown AI_PROVIDER/);
  });
});

describe("prompt", () => {
  it("documents every op kind", () => {
    const system = buildSystemPrompt("postgres");
    for (const kind of OP_KINDS) expect(system).toContain(`"op":"${kind}"`);
    expect(buildSystemPrompt("mysql")).toContain("MySQL notes");
  });
  it("exposes an object JSON schema for structured output", () => {
    const s = draftJsonSchema();
    expect(s.type).toBe("object");
    expect(s).not.toHaveProperty("$schema");
    expect(Object.keys(s.properties as object)).toEqual(["reply", "ops"]);
  });
});

describe("rate limiter", () => {
  it("allows up to the limit per window, per key", () => {
    const rl = createRateLimiter({ limit: 2, windowMs: 1000 });
    expect(rl.check("a", 0).ok).toBe(true);
    expect(rl.check("a", 10).ok).toBe(true);
    const blocked = rl.check("a", 20);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(980);
    expect(rl.check("b", 20).ok).toBe(true);
    expect(rl.check("a", 1001).ok).toBe(true);
  });
  it("evicts the oldest keys beyond maxKeys", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000, maxKeys: 2 });
    rl.check("a", 0);
    rl.check("b", 0);
    rl.check("c", 0);
    expect(rl.check("a", 1).ok).toBe(true);
  });
});
