import { describe, expect, it } from "vitest";
import { generateSeed, seedToJson, seedToSql } from "@/core/seed";
import type { SeedResult } from "@/core/seed";
import { DIALECTS } from "@/core/schema/types";
import type { Schema } from "@/core/schema/types";
import { buildTemplate, TEMPLATES } from "@/core/templates";
import { starterSchema } from "@/lib/starter";
import { build } from "../helpers";

/** Checks the generated rows against every constraint the schema declares. */
function checkIntegrity(schema: Schema, seed: SeedResult) {
  const byName = new Map(seed.tables.map((t) => [t.table, t]));
  const value = (table: string, row: number, column: string) => {
    const t = byName.get(table)!;
    return t.rows[row]![t.columns.indexOf(column)];
  };
  // Parents are inserted before children.
  const position = new Map(seed.tables.map((t, i) => [t.table, i]));
  for (const table of schema.tables) {
    const t = byName.get(table.name)!;
    const colName = (id: string) => table.columns.find((c) => c.id === id)!.name;
    for (const col of table.columns) {
      const values = t.rows.map((_, r) => value(table.name, r, col.name));
      if (!col.nullable) expect(values, `${table.name}.${col.name} null`).not.toContain(null);
      if (col.type.kind === "string")
        for (const v of values) if (typeof v === "string") expect(v.length).toBeLessThanOrEqual(col.type.length);
      if (col.type.kind === "enum") {
        const en = schema.enums.find((e) => e.id === (col.type as { enumId: string }).enumId)!;
        for (const v of values) if (v !== null) expect(en.values).toContain(v);
      }
    }
    const uniques = [
      table.primaryKey,
      ...table.columns.filter((c) => c.unique).map((c) => [c.id]),
      ...table.indexes.filter((i) => i.unique).map((i) => i.columns),
    ].filter((u) => u.length);
    for (const u of uniques) {
      // SQL allows repeated NULLs in a unique key.
      const keys = t.rows
        .map((_, r) => u.map((c) => value(table.name, r, colName(c))))
        .filter((k) => !k.includes(null))
        .map((k) => JSON.stringify(k));
      expect(new Set(keys).size, `${table.name} unique (${u.map(colName)})`).toBe(keys.length);
    }
  }
  for (const rel of schema.relations) {
    const from = schema.tables.find((t) => t.id === rel.from.tableId)!;
    const to = schema.tables.find((t) => t.id === rel.to.tableId)!;
    if (from.id !== to.id) expect(position.get(to.name)!).toBeLessThan(position.get(from.name)!);
    const fromCols = rel.from.columnIds.map((id) => from.columns.find((c) => c.id === id)!.name);
    const toCols = rel.to.columnIds.map((id) => to.columns.find((c) => c.id === id)!.name);
    const parentKeys = new Set(
      byName.get(to.name)!.rows.map((_, r) => JSON.stringify(toCols.map((c) => value(to.name, r, c)))),
    );
    byName.get(from.name)!.rows.forEach((_, r) => {
      const fk = fromCols.map((c) => value(from.name, r, c));
      if (fk.some((v) => v === null)) return;
      expect(parentKeys.has(JSON.stringify(fk)), `${rel.name} row ${r}`).toBe(true);
    });
  }
}

describe("generateSeed", () => {
  for (const t of TEMPLATES)
    for (const dialect of DIALECTS)
      it(`produces consistent rows for the ${t.id} template (${dialect})`, () => {
        const schema = buildTemplate(t.id, dialect);
        const seed = generateSeed(schema, { rows: 25 });
        expect(seed.tables).toHaveLength(schema.tables.length);
        checkIntegrity(schema, seed);
      });

  it("is deterministic and depends on the seed", () => {
    const schema = starterSchema();
    expect(generateSeed(schema, { seed: 7 })).toEqual(generateSeed(schema, { seed: 7 }));
    expect(generateSeed(schema, { seed: 7 })).not.toEqual(generateSeed(schema, { seed: 8 }));
  });

  it("uses realistic values from column names and caps rows", () => {
    const schema = starterSchema();
    const seed = generateSeed(schema, { rows: 5000 });
    const users = seed.tables.find((t) => t.table === "users")!;
    expect(users.rows).toHaveLength(1000);
    const email = users.rows[0]![users.columns.indexOf("email")] as string;
    expect(email).toMatch(/^[a-z.-]+\d+@example\.com$/);
  });

  it("limits 1-1 children to the number of parents and notes it", () => {
    const id = { name: "id", type: { kind: "int" as const }, default: { kind: "autoincrement" as const } };
    const schema = build([
      { op: "addTable", name: "users", columns: [id] },
      { op: "addTable", name: "profiles", columns: [id, { name: "user_id", type: { kind: "int" } }] },
      {
        op: "addRelation",
        from: { table: "profiles", columns: ["user_id"] },
        to: { table: "users" },
        cardinality: "1-1",
      },
    ]);
    const seed = generateSeed(schema, { rows: 5 });
    checkIntegrity(schema, seed);
    expect(seed.tables.find((t) => t.table === "profiles")!.rows).toHaveLength(5);
  });
});

describe("seed export", () => {
  it("writes multi-row INSERTs with escaped literals", () => {
    const schema = build([
      {
        op: "addTable",
        name: "notes",
        columns: [
          { name: "id", type: { kind: "int" }, default: { kind: "autoincrement" } },
          { name: "order", type: { kind: "int" } },
          { name: "done", type: { kind: "boolean" } },
          { name: "meta", type: { kind: "json" } },
        ],
      },
    ]);
    const seed = generateSeed(schema, { rows: 3 });
    const sql = seedToSql(schema, seed);
    expect(sql).toContain('INSERT INTO notes (id, "order", done, meta) VALUES');
    expect(sql.match(/^ {2}\(/gm)).toHaveLength(3);
    expect(sql.trimEnd().endsWith(";")).toBe(true);
    expect(sql).toMatch(/\(1, \d+, (TRUE|FALSE), '\{.*\}'\)/);

    const mysql = seedToSql({ ...schema, dialect: "mysql" }, seed);
    expect(mysql).toContain("INSERT INTO notes (id, `order`, done, meta) VALUES");

    const json = JSON.parse(seedToJson(seed)) as Record<string, Record<string, unknown>[]>;
    expect(json.notes).toHaveLength(3);
    expect(Object.keys(json.notes![0]!)).toEqual(["id", "order", "done", "meta"]);
  });
});
