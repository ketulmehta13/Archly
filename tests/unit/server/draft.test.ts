import { describe, expect, it } from "vitest";
import { draftWithRetry } from "@/server/ai/draft";
import type { AiProvider, CompletionRequest } from "@/server/ai/types";
import { starterSchema } from "@/lib/starter";

/** Provider that replays scripted responses and records every request. */
function scripted(responses: string[]) {
  const calls: CompletionRequest[] = [];
  const provider: AiProvider = {
    name: "mock",
    model: "scripted",
    complete(req) {
      calls.push(req);
      const next = responses[Math.min(calls.length - 1, responses.length - 1)]!;
      return Promise.resolve(next);
    },
  };
  return { provider, calls };
}

const valid = JSON.stringify({
  reply: "Added a phone column.",
  ops: [{ op: "addColumn", table: "users", column: { name: "phone", type: { kind: "string", length: 32 }, nullable: true } }],
});

const unknownTable = JSON.stringify({
  reply: "Added a phone column.",
  ops: [{ op: "addColumn", table: "user", column: { name: "phone", type: { kind: "text" }, nullable: true } }],
});

describe("draftWithRetry", () => {
  it("returns validated ops on the first valid attempt", async () => {
    const { provider, calls } = scripted([valid]);
    const r = await draftWithRetry({ provider, schema: starterSchema(), request: "add phone to users" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ops).toHaveLength(1);
    expect(r.attempts).toEqual([{ attempt: 0, ok: true }]);
    expect(calls).toHaveLength(1);
    // The current schema travels in the request turn, by name.
    expect(calls[0]!.messages.at(-1)!.content).toContain("table users");
    expect(calls[0]!.messages.at(-1)!.content).toContain("Request: add phone to users");
  });

  it("sends the requirements with the request, readable and without internal ids", async () => {
    const { provider, calls } = scripted([valid]);
    await draftWithRetry({
      provider,
      schema: starterSchema(),
      request: "Generate the database from the approved requirements",
      requirements: {
        appName: "Slotly",
        pitch: "",
        features: [{ id: "fea_1", name: "Booking", description: "", priority: "mvp", complexity: "medium" }],
        roles: [{ id: "rol_1", name: "Client", description: "" }],
        stories: [{ id: "sto_55cbe492379c", roleId: "rol_1", want: "book a slot", soThat: "", featureId: "fea_1" }],
        notes: [],
      },
    });
    const turn = calls[0]!.messages.at(-1)!.content;
    expect(turn).toContain("App requirements (approved):");
    expect(turn).toContain("As Client, I want to book a slot [Booking]");
    expect(turn).not.toContain("sto_55cbe492379c");
    expect(calls[0]!.context.requirements?.features).toHaveLength(1);
  });

  it("feeds validation errors back to the model and succeeds on retry", async () => {
    const { provider, calls } = scripted([unknownTable, valid]);
    const r = await draftWithRetry({ provider, schema: starterSchema(), request: "add phone to users" });
    expect(r.ok).toBe(true);
    expect(r.attempts.map((a) => a.ok)).toEqual([false, true]);
    expect(calls).toHaveLength(2);
    const retry = calls[1]!.messages;
    expect(retry.at(-2)).toEqual({ role: "assistant", content: unknownTable });
    expect(retry.at(-1)!.content).toContain("TABLE_NOT_FOUND");
    expect(retry.at(-1)!.content).toContain("'users'");
  });

  it("gives up after the configured number of retries", async () => {
    const { provider, calls } = scripted([unknownTable]);
    const r = await draftWithRetry({ provider, schema: starterSchema(), request: "x", maxRetries: 2 });
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(3);
    if (r.ok) return;
    expect(r.errors[0]!.code).toBe("TABLE_NOT_FOUND");
    expect(r.reply).toBe("Added a phone column.");
  });

  it("recovers from non-JSON output", async () => {
    const { provider, calls } = scripted(["Sure! Here you go.", "```json\n" + valid + "\n```"]);
    const r = await draftWithRetry({ provider, schema: starterSchema(), request: "x" });
    expect(r.ok).toBe(true);
    expect(calls[1]!.messages.at(-1)!.content).toContain("not valid JSON");
  });

  it("rejects ops of an unknown kind with a helpful message", async () => {
    const bad = JSON.stringify({ reply: "", ops: [{ op: "createTable", name: "x" }] });
    const { provider, calls } = scripted([bad, valid]);
    await draftWithRetry({ provider, schema: starterSchema(), request: "x" });
    expect(calls[1]!.messages.at(-1)!.content).toContain("Unknown op");
  });

  it("passes prior conversation before the request turn", async () => {
    const { provider, calls } = scripted([valid]);
    await draftWithRetry({
      provider,
      schema: starterSchema(),
      request: "now add phone",
      history: [
        { role: "user", content: "hi" },
        { role: "assistant", content: "hello" },
      ],
    });
    expect(calls[0]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("propagates provider failures", async () => {
    const provider: AiProvider = {
      name: "mock",
      model: "x",
      complete: () => Promise.reject(new Error("boom")),
    };
    await expect(draftWithRetry({ provider, schema: starterSchema(), request: "x" })).rejects.toThrow("boom");
  });
});

describe("draftWithRetry with a focused table", () => {
  const ordersOnly = JSON.stringify({
    reply: "Added a note.",
    ops: [{ op: "addColumn", table: "orders", column: { name: "note", type: { kind: "text" }, nullable: true } }],
  });

  it("tells the model about the scope and rejects out-of-scope ops", async () => {
    const { provider, calls } = scripted([valid, ordersOnly]);
    const r = await draftWithRetry({ provider, schema: starterSchema(), request: "add a note", focus: "orders" });
    expect(r.ok).toBe(true);
    expect(calls[0]!.messages.at(-1)!.content).toContain('selected the table "orders"');
    expect(calls[1]!.messages.at(-1)!.content).toContain("OUT_OF_SCOPE");
  });

  it("fails cleanly when the model keeps editing other tables", async () => {
    const { provider } = scripted([valid]);
    const r = await draftWithRetry({ provider, schema: starterSchema(), request: "x", focus: "orders", maxRetries: 1 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]!.code).toBe("OUT_OF_SCOPE");
  });
});

describe("token usage", () => {
  it("sums usage reported by the provider across retries", async () => {
    let n = 0;
    const provider: AiProvider = {
      name: "mock",
      model: "usage",
      complete(req) {
        req.onUsage?.({ inputTokens: 100, outputTokens: 20, cachedTokens: 50 });
        return Promise.resolve(n++ === 0 ? unknownTable : valid);
      },
    };
    const r = await draftWithRetry({ provider, schema: starterSchema(), request: "add phone to users" });
    expect(r.ok).toBe(true);
    expect(r.usage).toEqual({ inputTokens: 200, outputTokens: 40, cachedTokens: 100 });
  });
});
