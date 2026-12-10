import { beforeEach, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as livePg from "@/app/api/import/postgres/route";
import { importSchema } from "@/core/import";
import { setDbForTests } from "@/server/db";
import { createMemoryDb } from "@/server/db/memory";
import { HttpError } from "@/server/http";
import {
  catalogToDdl,
  introspectPostgres,
  isBlockedAddress,
  parseConnectionString,
  type CatalogRows,
  type PgConnectConfig,
} from "@/server/introspect/postgres";

const SECRET = "s3cr3t-pa55";

const CATALOG: CatalogRows = {
  enums: [{ name: "order_status", labels: ["pending", "paid", "shipped"] }],
  tables: [
    { name: "users", row_estimate: "1200" },
    { name: "orders", row_estimate: -1 },
  ],
  columns: [
    { table: "users", name: "id", type: "bigint", not_null: true, default: null, identity: "a", generated: "" },
    {
      table: "users",
      name: "email",
      type: "character varying(255)",
      not_null: true,
      default: null,
      identity: "",
      generated: "",
    },
    {
      table: "users",
      name: "created_at",
      type: "timestamp with time zone",
      not_null: true,
      default: "now()",
      identity: "",
      generated: "",
    },
    {
      table: "orders",
      name: "id",
      type: "uuid",
      not_null: true,
      default: "gen_random_uuid()",
      identity: "",
      generated: "",
    },
    { table: "orders", name: "user_id", type: "bigint", not_null: true, default: null, identity: "", generated: "" },
    {
      table: "orders",
      name: "status",
      type: "order_status",
      not_null: true,
      default: "'pending'::order_status",
      identity: "",
      generated: "",
    },
    {
      table: "orders",
      name: "total",
      type: "numeric(10,2)",
      not_null: false,
      default: null,
      identity: "",
      generated: "",
    },
  ],
  constraints: [
    { table: "users", name: "users_pkey", type: "p", def: "PRIMARY KEY (id)" },
    { table: "users", name: "users_email_key", type: "u", def: "UNIQUE (email)" },
    { table: "orders", name: "orders_pkey", type: "p", def: "PRIMARY KEY (id)" },
    { table: "orders", name: "orders_total_check", type: "c", def: "CHECK (total >= 0::numeric)" },
    {
      table: "orders",
      name: "orders_user_id_fkey",
      type: "f",
      def: "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE",
    },
  ],
  indexes: [{ table: "orders", def: "CREATE INDEX orders_status_idx ON public.orders USING btree (status)" }],
  comments: [{ table: "orders", column: "total", comment: "Order total in the shop's currency" }],
};

/** Fake pg client: records the config and every query, answers with CATALOG. */
function fakePg(opts: { fail?: { code?: string; message: string }; catalog?: CatalogRows } = {}) {
  const queries: { sql: string; params?: unknown[] }[] = [];
  const state: { config?: PgConnectConfig; ended: boolean } = { ended: false };
  const catalog = opts.catalog ?? CATALOG;
  const createClient = (config: PgConnectConfig) => {
    state.config = config;
    return {
      async connect() {
        if (opts.fail) throw Object.assign(new Error(opts.fail.message), { code: opts.fail.code });
      },
      async query(sql: string, params?: unknown[]) {
        queries.push({ sql, params });
        const key = sql.includes("pg_enum")
          ? "enums"
          : sql.includes("format_type")
            ? "columns"
            : sql.includes("pg_get_constraintdef")
              ? "constraints"
              : sql.includes("pg_get_indexdef")
                ? "indexes"
                : sql.includes("col_description")
                  ? "comments"
                  : sql.includes("relkind")
                    ? "tables"
                    : null;
        return { rows: key ? catalog[key] : [] };
      },
      async end() {
        state.ended = true;
      },
    };
  };
  return { createClient, queries, state };
}

describe("parseConnectionString", () => {
  it("reads the parts and defaults to TLS", () => {
    expect(parseConnectionString(`postgresql://app:${SECRET}@db.example.com:6543/shop?pgbouncer=true`)).toEqual({
      host: "db.example.com",
      port: 6543,
      user: "app",
      password: SECRET,
      database: "shop",
      sslmode: "require",
    });
  });

  it("rejects other protocols and missing users without echoing secrets", () => {
    expect(() => parseConnectionString("mysql://u:p@h/db")).toThrow("postgres://");
    expect(() => parseConnectionString("postgres://db.example.com/x")).toThrow("user name");
    expect(() => parseConnectionString(`not a url ${SECRET}`)).toThrow(HttpError);
    try {
      parseConnectionString(`not a url ${SECRET}`);
    } catch (e) {
      expect((e as Error).message).not.toContain(SECRET);
    }
  });
});

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.5",
    "192.168.1.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "not-an-ip",
  ])("blocks %s", (ip) => expect(isBlockedAddress(ip)).toBe(true));

  it.each(["8.8.8.8", "34.120.10.1", "2606:4700::1111", "::ffff:8.8.8.8"])("allows %s", (ip) =>
    expect(isBlockedAddress(ip)).toBe(false),
  );
});

describe("introspectPostgres", () => {
  const publicHost = async () => ["34.120.10.1"];

  it("reads the catalog inside a read-only transaction with bound parameters", async () => {
    const pg = fakePg();
    const r = await introspectPostgres({
      connectionString: `postgres://app:${SECRET}@db.example.com/shop`,
      schema: "public",
      createClient: pg.createClient,
      resolve: publicHost,
    });
    expect(r.tables).toBe(2);
    // Planner estimates feed the migration safety check; never-analyzed tables (-1) are left out.
    expect(r.rowEstimates).toEqual({ users: 1200 });
    expect(pg.queries[0]!.sql).toBe("BEGIN TRANSACTION READ ONLY");
    expect(pg.queries.at(-1)!.sql).toBe("ROLLBACK");
    const catalogQueries = pg.queries.slice(1, -1);
    expect(catalogQueries).toHaveLength(6);
    for (const q of catalogQueries) {
      expect(q.params).toEqual(["public"]);
      expect(q.sql).toMatch(/^SELECT/);
      expect(q.sql).toContain("pg_catalog.");
    }
    // Connects to the checked IP, verifies TLS against the original host name.
    expect(pg.state.config).toMatchObject({
      host: "34.120.10.1",
      port: 5432,
      database: "shop",
      ssl: { rejectUnauthorized: false, servername: "db.example.com" },
      statement_timeout: 10_000,
    });
    expect(pg.state.ended).toBe(true);
  });

  it("renders DDL that the SQL importer turns into the right schema", async () => {
    const ddl = catalogToDdl(CATALOG);
    const { schema } = importSchema(ddl, "sql", "postgres");
    expect(schema.enums.map((e) => e.name)).toEqual(["order_status"]);
    const users = schema.tables.find((t) => t.name === "users")!;
    const orders = schema.tables.find((t) => t.name === "orders")!;
    expect(users.columns.find((c) => c.name === "id")!.default).toEqual({ kind: "autoincrement" });
    const email = users.columns.find((c) => c.name === "email")!;
    expect(email.type).toEqual({ kind: "string", length: 255 });
    expect(
      email.unique || users.indexes.some((i) => i.unique && i.columns.length === 1 && i.columns[0] === email.id),
    ).toBe(true);
    expect(orders.columns.find((c) => c.name === "total")).toMatchObject({
      type: { kind: "decimal", precision: 10, scale: 2 },
      nullable: true,
      comment: "Order total in the shop's currency",
    });
    expect(orders.indexes.some((i) => i.columns.length === 1)).toBe(true);
    expect(schema.relations).toHaveLength(1);
    expect(schema.relations[0]).toMatchObject({ onDelete: "cascade" });
  });

  it("refuses private hosts unless allowed, before connecting", async () => {
    const pg = fakePg();
    const base = { connectionString: "postgres://u:p@localhost/db", createClient: pg.createClient };
    await expect(introspectPostgres({ ...base, resolve: async () => ["127.0.0.1"] })).rejects.toThrow(
      "private or local",
    );
    await expect(introspectPostgres({ ...base, resolve: async () => ["34.120.10.1", "10.0.0.8"] })).rejects.toThrow(
      "private or local",
    );
    expect(pg.queries).toHaveLength(0);
    await expect(
      introspectPostgres({ ...base, resolve: async () => ["127.0.0.1"], allowPrivate: true }),
    ).resolves.toMatchObject({ tables: 2 });
  });

  it("maps driver errors to friendly messages without leaking the connection string", async () => {
    const pg = fakePg({ fail: { code: "28P01", message: `password authentication failed for ${SECRET}` } });
    const err = await introspectPostgres({
      connectionString: `postgres://app:${SECRET}@db.example.com/shop`,
      createClient: pg.createClient,
      resolve: publicHost,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).message).toBe("The database rejected the user name or password.");
    expect((err as HttpError).message).not.toContain(SECRET);
    expect(pg.state.ended).toBe(true);
  });

  it("validates the schema name and reports empty schemas", async () => {
    const pg = fakePg({ catalog: { ...CATALOG, tables: [] } });
    const base = {
      connectionString: "postgres://u:p@db.example.com/x",
      createClient: pg.createClient,
      resolve: publicHost,
    };
    await expect(introspectPostgres({ ...base, schema: "public; DROP TABLE x" })).rejects.toThrow(
      "Invalid schema name",
    );
    await expect(introspectPostgres({ ...base, schema: "app" })).rejects.toThrow("No tables found");
  });
});

describe("POST /api/import/postgres", () => {
  type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
  let cookie = "";
  let ip = 0;
  const call = async (body: unknown, c = cookie) => {
    const res = await (livePg.POST as unknown as Handler)(
      new Request("http://localhost/api/import/postgres", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost",
          cookie: c,
          "x-forwarded-for": `10.4.0.${ip++}`,
        },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({}) },
    );
    return { status: res.status, data: (await res.json()) as { error?: string } };
  };

  beforeEach(async () => {
    setDbForTests(await createMemoryDb());
    const reg = await (register.POST as unknown as Handler)(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost", "x-forwarded-for": "10.4.1.1" },
        body: JSON.stringify({ email: "pg@example.com", password: "correct horse battery" }),
      }),
      { params: Promise.resolve({}) },
    );
    cookie = reg.headers.get("set-cookie")!.split(";")[0]!;
  });

  it("requires sign-in and validates input", async () => {
    expect((await call({ connectionString: "postgres://u:p@8.8.8.8/db" }, "")).status).toBe(401);
    expect((await call({ connectionString: "postgres://u:p@8.8.8.8/db", extra: 1 })).status).toBe(400);
    expect((await call({ connectionString: "postgres://u:p@8.8.8.8/db", schema: "a b" })).status).toBe(400);
  });

  it("blocks private addresses outside development", async () => {
    const r = await call({ connectionString: `postgres://u:${SECRET}@127.0.0.1:5432/db` });
    expect(r.status).toBe(400);
    expect(r.data.error).toContain("private or local");
    expect(JSON.stringify(r.data)).not.toContain(SECRET);
  });
});
