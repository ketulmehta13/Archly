import { describe, expect, it } from "vitest";
import { applySpecOps } from "@/core/ops/spec";
import { emptySchema } from "@/core/schema/types";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import { createMockProvider } from "@/server/ai/mock";
import { mockModuleDraft } from "@/server/ai/mock-modules";
import { draftModule } from "@/server/ai/module-draft";
import type { AiProvider, CompletionRequest } from "@/server/ai/types";

function scripted(responses: string[]) {
  const calls: CompletionRequest[] = [];
  const provider: AiProvider = {
    name: "mock",
    model: "scripted",
    complete(req) {
      calls.push(req);
      return Promise.resolve(responses[Math.min(calls.length - 1, responses.length - 1)]!);
    },
  };
  return { provider, calls };
}

const spec = () => joinSpec(emptySchema("postgres"), emptyExtras());

describe("draftModule (scoped module agent)", () => {
  it("returns validated requirements ops and sends the module context", async () => {
    const { provider, calls } = scripted([
      JSON.stringify({ reply: "Added a role.", ops: [{ op: "addRole", name: "Customer" }] }),
    ]);
    const r = await draftModule({ provider, module: "requirements", spec: spec(), request: "add a customer role" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ops).toEqual([{ op: "addRole", name: "Customer" }]);
    expect(calls[0]!.system).toContain("Requirements agent");
    expect(calls[0]!.messages.at(-1)!.content).toContain("Current requirements:");
    expect(calls[0]!.context.module).toBe("requirements");
  });

  it("rejects another module's ops as OUT_OF_SCOPE and retries with the error", async () => {
    const outOfScope = JSON.stringify({
      reply: "Dropped a table.",
      ops: [{ op: "dropTable", table: "users" }],
    });
    const fixed = JSON.stringify({ reply: "Added a feature.", ops: [{ op: "addFeature", name: "Search" }] });
    const { provider, calls } = scripted([outOfScope, fixed]);
    const r = await draftModule({ provider, module: "requirements", spec: spec(), request: "x" });
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.messages.at(-1)!.content).toContain("OUT_OF_SCOPE");
  });

  it("gives up after the retries with the last errors", async () => {
    const { provider, calls } = scripted([
      JSON.stringify({ reply: "", ops: [{ op: "addStory", role: "Nobody", want: "x" }] }),
    ]);
    const r = await draftModule({ provider, module: "requirements", spec: spec(), request: "x", maxRetries: 1 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(calls).toHaveLength(2);
    expect(r.errors[0]!.code).toBe("ITEM_NOT_FOUND");
  });

  it("reports malformed JSON back to the model", async () => {
    const { provider, calls } = scripted(["not json", JSON.stringify({ reply: "ok", ops: [] })]);
    const r = await draftModule({ provider, module: "requirements", spec: spec(), request: "x" });
    expect(r.ok).toBe(true);
    expect(calls[1]!.messages.at(-1)!.content).toContain("not valid JSON");
  });
});

describe("mock requirements agent", () => {
  it("drafts a full, valid requirements set from an app idea", async () => {
    const r = await draftModule({
      provider: createMockProvider(),
      module: "requirements",
      spec: spec(),
      request: "a booking app for a hair salon",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const applied = applySpecOps(spec(), r.ops);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const req = applied.spec.requirements;
    expect(req.appName).toBe("Slotly");
    expect(req.features.length).toBeGreaterThanOrEqual(4);
    expect(req.roles.map((x) => x.name)).toContain("Client");
    expect(req.stories.every((s) => s.featureId !== null)).toBe(true);
  });

  it("uses an explicit name and does not duplicate existing items", () => {
    const first = mockModuleDraft("requirements", spec(), "an online store called Bead Box");
    const s1 = applySpecOps(spec(), first.ops);
    expect(s1.ok).toBe(true);
    if (!s1.ok) return;
    expect(s1.spec.requirements.appName).toBe("Bead Box");
    const again = mockModuleDraft("requirements", s1.spec, "an online store called Bead Box");
    expect(again.ops.filter((o) => o.op === "addFeature")).toEqual([]);
  });

  it("understands simple edits", () => {
    const s = applySpecOps(spec(), mockModuleDraft("requirements", spec(), "a blog").ops);
    if (!s.ok) throw new Error("mock draft failed");
    const later = mockModuleDraft("requirements", s.spec, "mark Tags as later");
    expect(later.ops).toEqual([{ op: "updateFeature", feature: "Tags", priority: "later" }]);
    const add = mockModuleDraft("requirements", s.spec, "add features search and export");
    expect(add.ops.map((o) => (o as { name: string }).name)).toEqual(["Search", "Export"]);
  });
});
