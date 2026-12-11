import { describe, expect, it } from "vitest";
import { emptySchema } from "@/core/schema/types";
import { blueprintCompletion, moduleProgress } from "@/core/spec/progress";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import { build } from "../helpers";

const users = build([
  {
    op: "addTable",
    name: "users",
    columns: [{ name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } }],
    primaryKey: ["id"],
  },
]);

describe("moduleProgress", () => {
  it("reports every module empty for a new project", () => {
    const p = moduleProgress(joinSpec(emptySchema("postgres"), emptyExtras()));
    expect(Object.values(p).map((m) => m.status)).toEqual(["empty", "empty", "empty", "empty", "empty"]);
    expect(blueprintCompletion(p)).toBe(0);
  });

  it("marks the database done when every table has a primary key", () => {
    const p = moduleProgress(joinSpec(users, emptyExtras()));
    expect(p.database.status).toBe("done");
    expect(p.database.detail).toBe("1 table · 0 relations");
    expect(blueprintCompletion(p)).toBe(20);
  });

  it("keeps requirements started until features, roles and stories exist", () => {
    const extras = emptyExtras();
    extras.requirements.appName = "Shop";
    const started = moduleProgress(joinSpec(users, extras));
    expect(started.requirements.status).toBe("started");

    extras.requirements.features = [{ id: "ftr_1", name: "Cart", description: "", priority: "mvp", complexity: "small" }];
    extras.requirements.roles = [{ id: "rol_1", name: "Buyer", description: "" }];
    extras.requirements.stories = [{ id: "sto_1", roleId: "rol_1", want: "buy", soThat: "", featureId: "ftr_1" }];
    expect(moduleProgress(joinSpec(users, extras)).requirements.status).toBe("done");
  });

  it("treats a changed design as done", () => {
    const extras = emptyExtras();
    extras.design.radius = extras.design.radius + 4;
    expect(moduleProgress(joinSpec(users, extras)).design.status).toBe("done");
  });
});
