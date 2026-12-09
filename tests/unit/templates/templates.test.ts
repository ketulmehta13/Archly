import { describe, expect, it } from "vitest";
import { generateMongoose, generatePrisma, generateSql } from "@/core/codegen";
import { importSchema } from "@/core/import";
import { MAX_OPS_PER_BATCH } from "@/core/ops/types";
import { sequentialIds } from "@/core/schema/ids";
import { DIALECTS } from "@/core/schema/types";
import { validateSchema } from "@/core/schema/validate";
import { schemaSchema } from "@/core/schema/zod";
import { buildTemplate, findTemplate, TemplateError, TEMPLATES, templateOpCount, templateStats } from "@/core/templates";

describe("templates", () => {
  it("ships the five templates from the spec", () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(["saas", "ecommerce", "crm", "blog", "booking"]);
    for (const t of TEMPLATES) {
      expect(t.summary.length).toBeGreaterThan(20);
      expect(t.highlights.length).toBeGreaterThanOrEqual(2);
    }
  });

  for (const t of TEMPLATES)
    for (const dialect of DIALECTS)
      describe(`${t.id} (${dialect})`, () => {
        const schema = buildTemplate(t.id, dialect, { newId: sequentialIds() });

        it("builds a valid, non-trivial schema", () => {
          expect(schemaSchema.safeParse(schema).success).toBe(true);
          expect(validateSchema(schema)).toEqual([]);
          expect(schema.dialect).toBe(dialect);
          expect(schema.tables.length).toBeGreaterThanOrEqual(6);
          expect(schema.relations.length).toBeGreaterThanOrEqual(4);
          expect(templateOpCount(t.id, dialect)).toBeLessThanOrEqual(MAX_OPS_PER_BATCH);
        });

        it("gives every table a primary key and indexes every foreign key", () => {
          for (const table of schema.tables) expect(table.primaryKey.length, table.name).toBeGreaterThan(0);
          for (const r of schema.relations) {
            const child = schema.tables.find((x) => x.id === r.from.tableId)!;
            const lead = r.from.columnIds[0]!;
            const covered =
              child.primaryKey[0] === lead ||
              child.indexes.some((i) => i.columns[0] === lead) ||
              child.columns.some((c) => c.id === lead && c.unique);
            expect(covered, `${child.name}.${r.name}`).toBe(true);
          }
        });

        it("generates code and round-trips through SQL import", () => {
          const sql = generateSql(schema);
          expect(sql).toContain("CREATE TABLE");
          expect(generatePrisma(schema)).toContain("model ");
          expect(generateMongoose(schema)).toContain("Schema");
          const back = importSchema(sql, "sql", dialect);
          expect(back.skipped).toBe(0);
          expect(back.schema.tables.map((x) => x.name).sort()).toEqual(schema.tables.map((x) => x.name).sort());
          expect(back.schema.relations.length).toBe(schema.relations.length);
        });
      });

  it("is deterministic with a fixed id generator, and fresh otherwise", () => {
    const a = buildTemplate("blog", "postgres", { newId: sequentialIds() });
    const b = buildTemplate("blog", "postgres", { newId: sequentialIds() });
    expect(a).toEqual(b);
    const c = buildTemplate("blog", "postgres");
    expect(c.tables[0]!.id).not.toBe(a.tables[0]!.id);
  });

  it("uses plain timestamps on MySQL", () => {
    const s = buildTemplate("crm", "mysql");
    const created = s.tables[0]!.columns.find((c) => c.name === "created_at")!;
    expect(created.type).toEqual({ kind: "timestamp", withTimezone: false });
  });

  it("reports stats and rejects unknown ids", () => {
    expect(templateStats("blog").tables).toContain("post_tags");
    expect(findTemplate("nope")).toBeUndefined();
    expect(findTemplate(42)).toBeUndefined();
    expect(() => buildTemplate("nope", "postgres")).toThrow(TemplateError);
  });
});
