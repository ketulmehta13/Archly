import { describe, expect, it } from "vitest";
import { validateSchema } from "@/core/schema/validate";
import { schemaSchema } from "@/core/schema/zod";
import type { Schema } from "@/core/schema/types";
import { shopSchema } from "../helpers";

describe("schemaSchema (Zod)", () => {
  it("accepts schemas produced by applyOps", () => {
    expect(schemaSchema.safeParse(shopSchema()).success).toBe(true);
  });

  it("rejects unknown keys and wrong types", () => {
    const s = shopSchema() as unknown as Record<string, unknown>;
    expect(schemaSchema.safeParse({ ...s, extra: true }).success).toBe(false);
    expect(schemaSchema.safeParse({ ...s, dialect: "sqlite" }).success).toBe(false);
  });
});

describe("validateSchema", () => {
  it("finds no issues in a valid schema", () => {
    expect(validateSchema(shopSchema())).toEqual([]);
  });

  it("detects dangling references and duplicate names in hand-built (imported) schemas", () => {
    const s = shopSchema();
    const broken: Schema = {
      ...s,
      tables: [...s.tables, { ...s.tables[0]!, id: "tbl_dup", name: "Users" }],
      relations: [{ ...s.relations[0]!, id: "rel_x", name: "fk_ghost", to: { tableId: "tbl_missing", columnIds: ["c"] } }],
    };
    const codes = validateSchema(broken).map((i) => i.code);
    expect(codes).toContain("NAME_TAKEN");
    expect(codes).toContain("DANGLING_REFERENCE");
  });

  it("detects enum columns pointing at a missing enum", () => {
    const s = shopSchema();
    const broken: Schema = { ...s, enums: [] };
    expect(validateSchema(broken).map((i) => i.code)).toContain("DANGLING_REFERENCE");
  });
});
