import { describe, expect, it } from "vitest";
import { checkQuery } from "@/core/query/check";
import { buildTemplate, TEMPLATES } from "@/core/templates";
import { askSchema } from "@/server/ai/ask";
import { mockAsk } from "@/server/ai/mock";
import type { AiProvider, CompletionRequest } from "@/server/ai/types";
import { starterSchema } from "@/lib/starter";

const schema = starterSchema();

describe("checkQuery", () => {
  it("accepts a valid join with aliases, CTEs, comments and EXTRACT", () => {
    expect(
      checkQuery(
        schema,
        `-- orders per user
WITH recent AS (SELECT * FROM orders o WHERE EXTRACT(year FROM o.created_at) = 2026)
SELECT u.id, u.email, COUNT(r.id) AS n
FROM users AS u
LEFT JOIN recent r ON r.user_id = u.id
WHERE u.email <> 'drop table; delete'
GROUP BY u.id, u.email
ORDER BY n DESC
LIMIT 10;`,
      ),
    ).toEqual([]);
  });

  it("rejects writes, multiple statements and unknown names with hints", () => {
    expect(checkQuery(schema, "DELETE FROM users;")).toEqual([
      "Only read-only queries (SELECT or WITH … SELECT) are allowed.",
      "The query must not modify data or schema (no INSERT, UPDATE, DELETE, DDL or GRANT).",
    ]);
    expect(checkQuery(schema, "SELECT 1; SELECT 2;")).toContain("Return exactly one SQL statement.");
    expect(checkQuery(schema, "SELECT * FROM user")).toEqual(["Table 'user' does not exist. Did you mean 'users'?"]);
    expect(checkQuery(schema, "SELECT u.emial FROM users u")).toEqual([
      "Column 'emial' does not exist on table 'users'. Did you mean 'email'?",
    ]);
    expect(checkQuery(schema, "  ")).toEqual(["The SQL is empty."]);
  });
});

describe("mockAsk", () => {
  it("writes valid queries for counts, joins and plain lookups", () => {
    for (const q of ["How many orders does each user have?", "latest orders with their user", "list products", "count users"]) {
      const { sql } = mockAsk(schema, q);
      expect(checkQuery(schema, sql), `${q}\n${sql}`).toEqual([]);
    }
    expect(mockAsk(schema, "How many orders does each user have?").sql).toContain("GROUP BY");
    expect(mockAsk(schema, "count users").sql).toBe("SELECT COUNT(*) AS total\nFROM users;");
  });

  it("produces valid SQL for every template", () => {
    for (const t of TEMPLATES) {
      const s = buildTemplate(t.id, "mysql");
      const names = s.tables.map((x) => x.name);
      const { sql } = mockAsk(s, `how many ${names[1]} per ${names[0]}`);
      expect(checkQuery(s, sql), sql).toEqual([]);
    }
  });
});

describe("askSchema", () => {
  const provider = (responses: string[]) => {
    const calls: CompletionRequest[] = [];
    const p: AiProvider = {
      name: "mock",
      model: "scripted",
      complete(req) {
        calls.push(req);
        req.onUsage?.({ inputTokens: 10, outputTokens: 5 });
        return Promise.resolve(responses[Math.min(calls.length - 1, responses.length - 1)]!);
      },
    };
    return { p, calls };
  };

  it("retries with the problems and returns a checked query", async () => {
    const bad = JSON.stringify({ sql: "SELECT * FROM user;", explanation: "x" });
    const good = JSON.stringify({ sql: "SELECT * FROM users;", explanation: "All users." });
    const { p, calls } = provider([bad, good]);
    const r = await askSchema({ provider: p, schema, question: "all users" });
    expect(r).toMatchObject({ ok: true, sql: "SELECT * FROM users;", explanation: "All users.", attempts: 2 });
    expect(r.usage).toMatchObject({ inputTokens: 20, outputTokens: 10 });
    expect(calls[0]!.context.task).toBe("ask");
    expect(calls[0]!.messages[0]!.content).toContain("table users");
    expect(calls[1]!.messages.at(-1)!.content).toContain("Did you mean 'users'?");
  });

  it("gives up with the remaining problems", async () => {
    const { p } = provider(["not json"]);
    const r = await askSchema({ provider: p, schema, question: "x" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems[0]).toContain("JSON");
  });
});
