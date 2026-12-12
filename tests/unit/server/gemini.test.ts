import { afterEach, describe, expect, it, vi } from "vitest";
import { createGeminiProvider } from "@/server/ai/gemini";
import { AiProviderError } from "@/server/ai/types";

// No network: fetch is stubbed per test.
const ok = (text: string) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const busy = () => new Response(JSON.stringify({ error: { code: 503, status: "UNAVAILABLE" } }), { status: 503 });
const req = { system: "s", messages: [{ role: "user" as const, content: "hi" }], context: {} } as never;

afterEach(() => vi.unstubAllGlobals());

function stub(...responses: (() => Response)[]) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(decodeURIComponent(url.split("/models/")[1]!.split(":")[0]!));
      const next = responses.shift();
      if (!next) throw new Error("unexpected call");
      return next();
    }),
  );
  return calls;
}

describe("Gemini overload handling", () => {
  it("retries a 503 'high demand' answer and succeeds", async () => {
    const calls = stub(busy, () => ok('{"a":1}'));
    const p = createGeminiProvider("k", "main-model", "backup-model", [0, 0]);
    expect(await p.complete(req)).toBe('{"a":1}');
    expect(calls).toEqual(["main-model", "main-model"]);
  });

  it("falls back to the second model when the main one stays busy", async () => {
    const calls = stub(busy, busy, busy, () => ok("{}"));
    const p = createGeminiProvider("k", "main-model", "backup-model", [0, 0]);
    expect(await p.complete(req)).toBe("{}");
    expect(calls).toEqual(["main-model", "main-model", "main-model", "backup-model"]);
  });

  it("fails at once on a non-busy error (e.g. a bad key)", async () => {
    const calls = stub(() => new Response("bad key", { status: 403 }));
    const p = createGeminiProvider("k", "main-model", "backup-model", [0, 0]);
    await expect(p.complete(req)).rejects.toMatchObject({ status: 403 });
    expect(calls).toEqual(["main-model"]);
  });

  it("reports busy when every attempt is busy", async () => {
    stub(busy, busy, busy, busy);
    const p = createGeminiProvider("k", "main-model", "backup-model", [0, 0]);
    const e = await p.complete(req).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AiProviderError);
    expect((e as AiProviderError).status).toBe(503);
  });
});
