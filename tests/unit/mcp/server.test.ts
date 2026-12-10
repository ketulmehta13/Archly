import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "@/mcp/server";

let root: string;
let outside: string;
let client: Client;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "draftdb-mcp-"));
  outside = mkdtempSync(join(tmpdir(), "draftdb-outside-"));
  const server = createServer({ root, version: "test" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
});

afterEach(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  const content = r.content as { type: string; text: string }[];
  return { text: content.map((c) => c.text).join("\n"), isError: r.isError === true };
}

const usersTable = {
  op: "addTable",
  name: "users",
  columns: [
    { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
    { name: "email", type: { kind: "string", length: 255 }, unique: true },
    { name: "nickname", type: { kind: "string", length: 50 }, nullable: true },
  ],
  primaryKey: ["id"],
};
const postsOps = [
  {
    op: "addTable",
    name: "posts",
    columns: [
      { name: "id", type: { kind: "uuid" }, default: { kind: "uuid" } },
      { name: "user_id", type: { kind: "uuid" } },
      { name: "title", type: { kind: "string", length: 200 } },
    ],
    primaryKey: ["id"],
  },
  { op: "addRelation", from: { table: "posts", columns: ["user_id"] }, to: { table: "users" }, onDelete: "cascade" },
];

const schemaFile = () => JSON.parse(readFileSync(join(root, "draftdb.schema.json"), "utf8")) as { tables: { name: string; columns: { name: string }[] }[] };

async function setup() {
  await call("init_schema", { dialect: "postgres" });
  const r = await call("apply_ops", { ops: [usersTable], label: "users" });
  expect(r.isError).toBe(false);
}

describe("DraftDB MCP server", () => {
  it("lists the tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["apply_ops", "describe_ops", "export", "get_schema", "import_schema", "init_schema", "lint_schema", "list_versions", "propose_ops", "undo"].sort(),
    );
  });

  it("explains what to do when there is no schema yet", async () => {
    const r = await call("get_schema");
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/init_schema or import_schema/);
  });

  it("creates a schema, applies ops and reads it back", async () => {
    await setup();
    const r = await call("apply_ops", { ops: postsOps });
    expect(r.isError).toBe(false);
    expect(r.text).toMatch(/Saved as version 3/);
    expect(r.text).toMatch(/\+1 table/);
    expect(r.text).toMatch(/CREATE TABLE posts/);

    const s = await call("get_schema");
    expect(s.text).toMatch(/PostgreSQL · 2 tables · version 3/);
    expect(s.text).toMatch(/posts/);
    expect(schemaFile().tables.map((t) => t.name)).toEqual(["users", "posts"]);

    const v = await call("list_versions");
    expect(v.text.split("\n")).toHaveLength(3);
    expect(v.text).toMatch(/^\* v3/m);
  });

  it("describes the op format", async () => {
    const r = await call("describe_ops");
    expect(r.text).toMatch(/"op":"addTable"/);
    expect(r.text).toMatch(/Conventions/);
  });

  it("propose_ops validates without saving", async () => {
    await setup();
    const before = readFileSync(join(root, "draftdb.schema.json"), "utf8");

    const good = await call("propose_ops", { ops: postsOps });
    expect(good.isError).toBe(false);
    expect(good.text).toMatch(/Valid: 2 ops would apply/);
    expect(good.text).toMatch(/Nothing was saved/);

    const bad = await call("propose_ops", { ops: [{ op: "addColumn", table: "nope", column: { name: "x", type: { kind: "int" } } }] });
    expect(bad.text).toMatch(/Invalid/);
    expect(bad.text).toMatch(/TABLE_NOT_FOUND/);

    const shape = await call("propose_ops", { ops: [{ op: "addRelation", cardinality: "N-N", through: "x" }] });
    expect(shape.text).toMatch(/Expected shapes:\n {2}addRelation: /);

    expect(readFileSync(join(root, "draftdb.schema.json"), "utf8")).toBe(before);
  });

  it("apply_ops with an invalid op changes nothing and reports an error", async () => {
    await setup();
    const before = readFileSync(join(root, "draftdb.schema.json"), "utf8");
    const r = await call("apply_ops", { ops: [{ op: "dropTable", table: "missing" }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/TABLE_NOT_FOUND/);
    expect(readFileSync(join(root, "draftdb.schema.json"), "utf8")).toBe(before);
  });

  it("reports safety findings, exports the migration and undoes the change", async () => {
    await setup();
    const drop = [{ op: "dropColumn", table: "users", column: "nickname" }];
    const p = await call("propose_ops", { ops: drop });
    expect(p.text).toMatch(/DROP_COLUMN/);
    expect(p.text).toMatch(/danger/);

    await call("apply_ops", { ops: drop });
    const m = await call("export", { format: "migration" });
    expect(m.text).toMatch(/Migration from version 2 to the current schema/);
    expect(m.text).toMatch(/DROP COLUMN nickname/);
    expect(m.text).toMatch(/\[DANGER\] DROP_COLUMN/);

    const full = await call("export", { format: "migration", from: "empty" });
    expect(full.text).toMatch(/CREATE TABLE users/);

    const u = await call("undo");
    expect(u.text).toMatch(/Undid version 3/);
    expect(schemaFile().tables[0]!.columns.map((c) => c.name)).toContain("nickname");

    await call("undo"); // back to the empty schema
    expect(schemaFile().tables).toHaveLength(0);
    const none = await call("undo");
    expect(none.isError).toBe(true);
    expect(none.text).toMatch(/Nothing to undo/);
  });

  it("exports code and writes files only inside the project folder", async () => {
    await setup();
    const sql = await call("export", { format: "sql" });
    expect(sql.text).toMatch(/CREATE TABLE users/);
    const prisma = await call("export", { format: "prisma" });
    expect(prisma.text).toMatch(/model User/);

    const w = await call("export", { format: "prisma", output: "prisma/schema.prisma" });
    expect(w.isError).toBe(false);
    expect(readFileSync(join(root, "prisma", "schema.prisma"), "utf8")).toMatch(/model User/);

    const escape = await call("export", { format: "sql", output: "../escape.sql" });
    expect(escape.isError).toBe(true);
    expect(escape.text).toMatch(/outside the project folder/);
    const absolute = await call("export", { format: "sql", output: join(outside, "x.sql") });
    expect(absolute.isError).toBe(true);
    expect(existsSync(join(outside, "x.sql"))).toBe(false);

    writeFileSync(join(outside, "secret.sql"), "CREATE TABLE secret (id int primary key);");
    const read = await call("import_schema", { path: join(outside, "secret.sql") });
    expect(read.isError).toBe(true);
  });

  it("imports SQL and Prisma files, and undo returns to the previous schema", async () => {
    writeFileSync(
      join(root, "schema.sql"),
      `CREATE TABLE authors (id serial PRIMARY KEY, name varchar(100) NOT NULL);
       CREATE TABLE books (id serial PRIMARY KEY, author_id int NOT NULL REFERENCES authors(id), title text NOT NULL);`,
    );
    const r = await call("import_schema", { path: "schema.sql" });
    expect(r.isError).toBe(false);
    expect(r.text).toMatch(/2 tables/);

    writeFileSync(join(root, "schema.prisma"), `model Tag {\n  id   Int    @id @default(autoincrement())\n  name String @unique\n}\n`);
    const p = await call("import_schema", { path: "schema.prisma" });
    expect(p.text).toMatch(/1 tables/);
    expect(p.text).toMatch(/call undo/);

    await call("undo");
    expect(schemaFile().tables.map((t) => t.name)).toEqual(["authors", "books"]);

    const missing = await call("import_schema", { path: "nope.sql" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/File not found/);
  });

  it("keeps hand edits to the schema file as a version", async () => {
    await setup();
    const edited = JSON.parse(readFileSync(join(root, "draftdb.schema.json"), "utf8")) as { tables: { name: string }[] };
    edited.tables[0]!.name = "members";
    writeFileSync(join(root, "draftdb.schema.json"), JSON.stringify(edited));

    const u = await call("undo");
    expect(u.text).toMatch(/Undid version 3 \(Edits made outside DraftDB\)/);
    expect(schemaFile().tables[0]!.name).toBe("users");
    const v = await call("list_versions");
    expect(v.text).toMatch(/Edits made outside DraftDB/);
  });

  it("rejects a schema file that is not valid", async () => {
    writeFileSync(join(root, "draftdb.schema.json"), "{not json");
    const r = await call("get_schema");
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/not valid JSON/);
  });

  it("lints the schema and its fixes can be applied", async () => {
    await setup();
    await call("apply_ops", { ops: postsOps });
    const lint = await call("lint_schema");
    expect(lint.text).toMatch(/missing-fk-index on posts/);
    const fix = lint.text.match(/Fix \(Index posts.*?\): (\[.*\])/);
    expect(fix).not.toBeNull();
    const r = await call("apply_ops", { ops: JSON.parse(fix![1]!) as unknown[] });
    expect(r.isError).toBe(false);
    expect((await call("lint_schema")).text).not.toMatch(/missing-fk-index on posts/);
  });
});
