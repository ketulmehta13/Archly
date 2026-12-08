import { describe, expect, it } from "vitest";
import { checkDraft, parseAiResponse, parseOps } from "@/core/ops/draft";
import { formatIssuesForLlm } from "@/core/ops/issues";
import { sequentialIds } from "@/core/schema/ids";
import { shopSchema } from "../helpers";

const opts = { newId: sequentialIds(1000) };

describe("parseAiResponse", () => {
  it("accepts a well-formed response", () => {
    const r = parseAiResponse({
      reply: "Added a phone column.",
      ops: [{ op: "addColumn", table: "users", column: { name: "phone", type: { kind: "text" }, nullable: true } }],
    });
    expect(r.ok).toBe(true);
  });

  it("names unknown ops and lists the allowed ones", () => {
    const r = parseAiResponse({ reply: "", ops: [{ op: "createTable", name: "x" }] });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]).toMatchObject({ opIndex: 0, path: "ops[0].op", code: "INVALID_SHAPE" });
    expect(r.errors[0]!.message).toContain("addTable");
  });

  it("reports unknown keys and bad types with op-relative paths", () => {
    const r = parseAiResponse({
      reply: "x",
      ops: [
        { op: "dropTable", table: "users" },
        { op: "addColumn", table: "users", column: { name: "a", type: { kind: "varchar" } }, extra: 1 },
      ],
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.every((e) => e.opIndex === 1)).toBe(true);
    expect(r.errors.map((e) => e.path)).toEqual(expect.arrayContaining(["ops[1]"]));
  });

  it("rejects a missing reply and a non-array ops", () => {
    const r = parseAiResponse({ ops: {} });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.path)).toEqual(expect.arrayContaining(["reply", "ops"]));
  });

  it("rejects changeColumn with an empty set", () => {
    const r = parseOps([{ op: "changeColumn", table: "users", column: "name", set: {} }]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]!.message).toContain("at least one");
  });

  it("caps batch size", () => {
    const many = Array.from({ length: 101 }, () => ({ op: "dropTable", table: "x" }));
    expect(parseOps(many).ok).toBe(false);
  });
});

describe("checkDraft", () => {
  it("returns the new schema and expanded ops on success", () => {
    const r = checkDraft(
      shopSchema(),
      {
        reply: "Products can now have many tags.",
        ops: [
          { op: "addTable", name: "products", columns: [{ name: "id", type: { kind: "uuid" } }] },
          { op: "addTable", name: "tags", columns: [{ name: "id", type: { kind: "uuid" } }] },
          { op: "addRelation", from: { table: "products" }, to: { table: "tags" }, cardinality: "N-N", through: "product_tags" },
        ],
      },
      opts,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ops).toHaveLength(2 + 4);
    expect(r.schema.tables.map((t) => t.name)).toContain("product_tags");
  });

  it("returns integrity errors (with the reply) for the retry loop", () => {
    const r = checkDraft(
      shopSchema(),
      { reply: "Done", ops: [{ op: "addColumn", table: "order", column: { name: "x", type: { kind: "int" } } }] },
      opts,
    );
    expect(r).toMatchObject({ ok: false, reply: "Done" });
    if (r.ok) return;
    const text = formatIssuesForLlm(r.errors);
    expect(text).toBe("- ops[0].table [TABLE_NOT_FOUND] Table 'order' does not exist. Did you mean 'orders'?");
  });
});
