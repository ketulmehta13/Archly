import { describe, expect, it } from "vitest";
import { applySpecOps, batchModule, moduleOfOp, parseSpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { sequentialIds } from "@/core/schema/ids";
import { emptySchema } from "@/core/schema/types";
import { migrateExtras, migrateSpec } from "@/core/spec/migrate";
import { emptyExtras, joinSpec, splitSpec, SPEC_VERSION } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { build } from "../helpers";

const users = build([
  {
    op: "addTable",
    name: "users",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "email", type: { kind: "string", length: 255 }, unique: true },
    ],
    primaryKey: ["id"],
  },
]);

const ctx = () => ({ newId: sequentialIds(500) });

function specWith(extra: Partial<Spec> = {}): Spec {
  return { ...joinSpec(users, emptyExtras()), ...extra };
}

describe("spec migration", () => {
  it("wraps a v1 schema (an old DraftDB project) as spec.database with no data loss", () => {
    const r = migrateSpec(users)!;
    expect(r.migrated).toBe(true);
    expect(r.value.specVersion).toBe(SPEC_VERSION);
    expect(r.value.database).toEqual(users);
    expect(r.value.requirements.features).toEqual([]);
    expect(r.value.backend.endpoints).toEqual([]);
  });

  it("fills empty sections for a project stored without extras", () => {
    const r = migrateExtras(undefined);
    expect(r.value).toEqual(emptyExtras());
    expect(r.migrated).toBe(true);
    expect(r.dropped).toEqual([]);
  });

  it("keeps valid sections and resets only an invalid one", () => {
    const extras = emptyExtras();
    extras.requirements.appName = "Gym Pro";
    const r = migrateExtras({ ...extras, backend: { stack: "rails" } });
    expect(r.value.requirements.appName).toBe("Gym Pro");
    expect(r.value.backend.stack).toBe("nextjs");
    expect(r.dropped).toEqual(["backend"]);
    expect(r.migrated).toBe(false);
  });

  it("round-trips a v2 spec", () => {
    const spec = specWith();
    expect(migrateSpec(spec)!.value).toEqual(spec);
    expect(splitSpec(spec).schema).toBe(users);
  });

  it("returns null when the database part is unusable", () => {
    expect(migrateSpec({ formatVersion: 1, tables: "nope" })).toBeNull();
    expect(migrateSpec("text")).toBeNull();
  });

  it("gives an empty spec for null", () => {
    expect(migrateSpec(null, "mysql")!.value.database).toEqual(emptySchema("mysql"));
  });
});

describe("applySpecOps dispatcher", () => {
  it("applies existing database ops unchanged", () => {
    const r = applySpecOps(
      specWith(),
      [{ op: "addColumn", table: "users", column: { name: "name", type: { kind: "text" } } }],
      ctx(),
    );
    expect(r.ok).toBe(true);
    expect(r.spec.database.tables[0]!.columns.map((c) => c.name)).toEqual(["id", "email", "name"]);
    expect(r.modules).toEqual(["database"]);
  });

  it("leaves untouched sections with the same identity", () => {
    const spec = specWith();
    const r = applySpecOps(spec, [{ op: "addColumn", table: "users", column: { name: "x", type: { kind: "int" } } }], ctx());
    expect(r.spec.requirements).toBe(spec.requirements);
    expect(r.spec.design).toBe(spec.design);
  });

  it("keeps the submitted op index in errors", () => {
    const r = applySpecOps(
      specWith(),
      [
        { op: "addColumn", table: "users", column: { name: "ok", type: { kind: "int" } } },
        { op: "dropTable", table: "missing" },
      ],
      ctx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]!.opIndex).toBe(1);
      expect(r.errors[0]!.path).toMatch(/^ops\[1\]/);
    }
  });

  it("tags a table with features and roles, and drops tags with the table", () => {
    const extras = emptyExtras();
    extras.requirements.features = [
      { id: "ftr_1", name: "Sign up", description: "", priority: "mvp", complexity: "small" },
    ];
    extras.requirements.roles = [{ id: "rol_1", name: "Member", description: "" }];
    const spec = joinSpec(users, extras);
    const tagged = applySpecOps(spec, [{ op: "tagTable", table: "users", features: ["sign up"], roles: ["Member"] }], ctx());
    expect(tagged.ok).toBe(true);
    const id = users.tables[0]!.id;
    expect(tagged.spec.tableTags[id]).toEqual({ features: ["ftr_1"], roles: ["rol_1"] });

    const dropped = applySpecOps(tagged.spec, [{ op: "dropTable", table: "users" }], ctx());
    expect(dropped.ok).toBe(true);
    expect(dropped.spec.tableTags).toEqual({});
  });

  it("reports an unknown feature in tagTable", () => {
    const r = applySpecOps(specWith(), [{ op: "tagTable", table: "users", features: ["Ghost"] }], ctx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.code).toBe("ITEM_NOT_FOUND");
  });
});

describe("parseSpecOps scope", () => {
  it("rejects unknown ops with the allowed list", () => {
    const r = parseSpecOps([{ op: "launchRocket" }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.message).toMatch(/Unknown op/);
  });

  it("rejects another module's op as OUT_OF_SCOPE", () => {
    const r = parseSpecOps([{ op: "addTable", name: "x", columns: [{ name: "id", type: { kind: "int" } }] }], ["requirements"]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.code).toBe("OUT_OF_SCOPE");
  });

  it("parses valid database ops", () => {
    const ops: SpecOp[] = [{ op: "dropTable", table: "users" }];
    expect(parseSpecOps(ops, ["database"])).toEqual({ ok: true, ops });
    expect(moduleOfOp(ops[0]!)).toBe("database");
    expect(batchModule(ops)).toBe("database");
  });
});
