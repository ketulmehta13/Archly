import { describe, expect, it } from "vitest";
import { applyOps } from "@/core/ops/apply";
import { starterSchema } from "@/lib/starter";
import { appendVersion, initialVersion, MAX_VERSIONS, timeAgo } from "@/lib/versions";

describe("versions", () => {
  it("starts with an initial version", () => {
    const s = starterSchema();
    expect(initialVersion(s, 5)).toEqual({ n: 1, label: "Starting point", source: "initial", createdAt: 5, schema: s, ops: [] });
  });

  it("appends only when the schema changed", () => {
    const s = starterSchema();
    const v = [initialVersion(s)];
    expect(appendVersion(v, { schema: s, label: "x", source: "manual" })).toBe(v);

    const r = applyOps(s, [{ op: "renameTable", table: "users", to: "accounts" }]);
    if (!r.ok) throw new Error("expected ok");
    const next = appendVersion(v, { schema: r.schema, label: "  ", source: "ai", ops: [] }, 10);
    expect(next).toHaveLength(2);
    expect(next[1]).toMatchObject({ n: 2, label: "Version 2", source: "ai", createdAt: 10 });
  });

  it("caps the list but keeps numbering", () => {
    let schema = starterSchema();
    let versions = [initialVersion(schema)];
    for (let i = 0; i < MAX_VERSIONS + 5; i++) {
      schema = { ...schema };
      versions = appendVersion(versions, { schema, label: `v${i}`, source: "manual" });
    }
    expect(versions).toHaveLength(MAX_VERSIONS);
    expect(versions.at(-1)!.n).toBe(MAX_VERSIONS + 6);
  });

  it("formats relative times", () => {
    expect(timeAgo(0, 10_000)).toBe("just now");
    expect(timeAgo(0, 5 * 60_000)).toBe("5m ago");
    expect(timeAgo(0, 3 * 3_600_000)).toBe("3h ago");
    expect(timeAgo(0, 2 * 86_400_000)).toBe("2d ago");
  });
});
