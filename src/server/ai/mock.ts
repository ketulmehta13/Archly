import { dropColumnOps, dropTableOps, typeToInput } from "@/core/ops/builders";
import type { ColumnSpec, ColumnTypeInput, Op } from "@/core/ops/types";
import { junctionInfo } from "@/core/schema/cardinality";
import { isReservedWord, sameName, singularize } from "@/core/schema/naming";
import type { Requirements } from "@/core/modules/requirements/schema";
import type { Schema, Table } from "@/core/schema/types";
import { mockModuleDraft } from "./mock-modules";
import type { AiProvider, CompletionRequest } from "./types";

/**
 * Offline, deterministic "AI" for MOCK_AI=1: understands a handful of simple
 * phrasings with regexes and emits real ops, so the whole draft → validate →
 * review flow works without an API key (demos, tests, CI).
 */

interface Ctx {
  schema: Schema;
  tz: boolean;
  ops: Op[];
  notes: string[];
  /** Tables created earlier in this batch → their primary key type. */
  created: Map<string, ColumnTypeInput>;
}

const ARTICLES = /^(?:a|an|the|some|new)\s+/;

export function snake(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(ARTICLES, "")
    .replace(/\s+(?:columns?|fields?)$/, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function pluralize(word: string): string {
  if (word.endsWith("s")) return word;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(x|ch|sh)$/.test(word)) return `${word}es`;
  return `${word}s`;
}

function splitFields(list: string | undefined): string[] {
  if (!list) return [];
  return list
    .split(/,|\band\b|&/)
    .map(snake)
    .filter((f) => f.length > 0);
}

/** Existing (or just-created) table matching a word, tolerant of plurals. */
function resolveTable(ctx: Ctx, word: string): string | undefined {
  const w = snake(word);
  const candidates = [w, pluralize(w), singularize(w)];
  for (const c of candidates) {
    const t = ctx.schema.tables.find((t) => sameName(t.name, c));
    if (t) return t.name;
    for (const name of ctx.created.keys()) if (sameName(name, c)) return name;
  }
  return undefined;
}

function pkType(ctx: Ctx, table: string): ColumnTypeInput | undefined {
  const created = ctx.created.get(table);
  if (created) return created;
  const t = ctx.schema.tables.find((t) => t.name === table);
  if (!t || t.primaryKey.length !== 1) return undefined;
  const col = t.columns.find((c) => c.id === t.primaryKey[0]);
  return col ? typeToInput(ctx.schema, col.type) : undefined;
}

function idType(ctx: Ctx): ColumnTypeInput {
  // Follow the schema's existing convention for keys.
  for (const t of ctx.schema.tables) {
    const pk = t.columns.find((c) => c.id === t.primaryKey[0]);
    if (t.primaryKey.length === 1 && pk && pk.name === "id") return typeToInput(ctx.schema, pk.type);
  }
  return { kind: "uuid" };
}

function idColumn(ctx: Ctx): ColumnSpec {
  const type = idType(ctx);
  return {
    name: "id",
    type,
    default: type.kind === "uuid" ? { kind: "uuid" } : { kind: "autoincrement" },
  };
}

function timestamp(ctx: Ctx): ColumnTypeInput {
  return { kind: "timestamp", withTimezone: ctx.tz };
}

/** Infers a sensible column from its name. `existing` columns are nullable unless defaulted. */
function inferColumn(ctx: Ctx, name: string, existing: boolean): ColumnSpec {
  const n = name;
  let spec: ColumnSpec;
  if (n.endsWith("_id")) spec = { name: n, type: { kind: "uuid" } };
  else if (n === "created_at" || n === "updated_at")
    spec = { name: n, type: timestamp(ctx), default: { kind: "now" } };
  else if (n.endsWith("_at")) spec = { name: n, type: timestamp(ctx), nullable: true };
  else if (/^(is|has|can)_/.test(n) || n === "active" || n === "published")
    spec = { name: n, type: { kind: "boolean" }, default: { kind: "literal", value: false } };
  else if (n === "email") spec = { name: n, type: { kind: "string", length: 255 }, unique: true };
  else if (n === "slug" || n === "username" || n === "sku")
    spec = { name: n, type: { kind: "string", length: 120 }, unique: true };
  else if (/(price|amount|total|cost|balance|salary)$/.test(n))
    spec = { name: n, type: { kind: "decimal", precision: 10, scale: 2 } };
  else if (/(count|quantity|stock|age|position|rank|rating)$/.test(n))
    spec = { name: n, type: { kind: "int" }, default: { kind: "literal", value: 0 } };
  else if (/(body|content|description|bio|notes|summary|text)$/.test(n))
    spec = { name: n, type: { kind: "text" }, nullable: true };
  else if (/(date|birthday|_on)$/.test(n)) spec = { name: n, type: { kind: "date" }, nullable: true };
  else if (/(url|website|avatar|image)$/.test(n))
    spec = { name: n, type: { kind: "string", length: 2048 }, nullable: true };
  else if (/(data|metadata|settings|payload)$/.test(n)) spec = { name: n, type: { kind: "json" }, nullable: true };
  else spec = { name: n, type: { kind: "string", length: 255 } };

  if (existing && spec.default === undefined) spec.nullable = true;
  return spec;
}

/** FK + index for a `<parent>_id` column, if the parent table can be found. */
function linkForeignKey(ctx: Ctx, table: string, column: ColumnSpec, onDelete: "cascade" | "setNull" = "cascade") {
  if (!column.name.endsWith("_id")) return;
  const parent = resolveTable(ctx, column.name.slice(0, -3));
  if (!parent) return;
  const type = pkType(ctx, parent);
  if (type) column.type = type;
  return () => {
    ctx.ops.push({
      op: "addRelation",
      from: { table, columns: [column.name] },
      to: { table: parent },
      onDelete: column.nullable ? "setNull" : onDelete,
    });
    ctx.ops.push({ op: "addIndex", table, columns: [column.name] });
  };
}

function addTable(ctx: Ctx, rawName: string, fields: string[]): string | undefined {
  const name = pluralize(snake(rawName));
  if (!name) return undefined;
  if (resolveTable(ctx, name) === name) {
    ctx.notes.push(`${name} already exists`);
    return name;
  }
  const columns: ColumnSpec[] = [idColumn(ctx)];
  const after: (() => void)[] = [];
  for (const f of fields) {
    if (f === "id" || f === "created_at" || columns.some((c) => c.name === f)) continue;
    const col = inferColumn(ctx, f, false);
    const link = linkForeignKey(ctx, name, col);
    if (link) after.push(link);
    columns.push(col);
  }
  columns.push({ name: "created_at", type: timestamp(ctx), default: { kind: "now" } });
  ctx.ops.push({ op: "addTable", name, columns, primaryKey: ["id"] });
  ctx.created.set(name, idType(ctx));
  after.forEach((fn) => fn());
  ctx.notes.push(`added table ${name}`);
  return name;
}

function addColumns(ctx: Ctx, tableWord: string, fields: string[]) {
  const table = resolveTable(ctx, tableWord);
  if (!table) {
    ctx.notes.push(`couldn't find a table called "${tableWord}"`);
    return;
  }
  const existing = ctx.schema.tables.find((t) => t.name === table);
  for (const f of fields) {
    if (existing?.columns.some((c) => sameName(c.name, f))) {
      ctx.notes.push(`${table}.${f} already exists`);
      continue;
    }
    const col = inferColumn(ctx, f, Boolean(existing));
    const link = linkForeignKey(ctx, table, col);
    ctx.ops.push({ op: "addColumn", table, column: col });
    link?.();
    ctx.notes.push(`added ${table}.${f}`);
  }
}

function hasMany(ctx: Ctx, parentWord: string, childWord: string) {
  const parent = resolveTable(ctx, parentWord) ?? addTable(ctx, parentWord, ["name"]);
  if (!parent) return;
  const fk = `${singularize(parent)}_id`;
  const child = resolveTable(ctx, childWord);
  if (!child) {
    addTable(ctx, childWord, [fk]);
    return;
  }
  addColumns(ctx, child, [fk]);
}

function manyToMany(ctx: Ctx, aWord: string, bWord: string) {
  const a = resolveTable(ctx, aWord) ?? addTable(ctx, aWord, ["name"]);
  const b = resolveTable(ctx, bWord) ?? addTable(ctx, bWord, ["name"]);
  if (!a || !b) return;
  ctx.ops.push({
    op: "addRelation",
    from: { table: a },
    to: { table: b },
    cardinality: "N-N",
    through: `${singularize(a)}_${b}`,
  });
  ctx.notes.push(`linked ${a} and ${b} many-to-many`);
}

function entityTables(ctx: Ctx) {
  return ctx.schema.tables.filter((t) => !junctionInfo(ctx.schema, t));
}

const TEMPLATES: Record<string, (ctx: Ctx) => void> = {
  blog: (ctx) => {
    if (!resolveTable(ctx, "users")) addTable(ctx, "users", ["email", "name"]);
    addTable(ctx, "posts", ["user_id", "title", "slug", "body", "published_at"]);
    addTable(ctx, "comments", ["post_id", "user_id", "body"]);
    addTable(ctx, "tags", ["name"]);
    if (!resolveTable(ctx, "post_tags")) manyToMany(ctx, "posts", "tags");
  },
  shop: (ctx) => {
    if (!resolveTable(ctx, "customers")) addTable(ctx, "customers", ["email", "name"]);
    addTable(ctx, "products", ["sku", "name", "price", "stock"]);
    addTable(ctx, "orders", ["customer_id", "total"]);
    addTable(ctx, "order_items", ["order_id", "product_id", "quantity", "unit_price"]);
  },
};

type Rule = [RegExp, (ctx: Ctx, m: RegExpMatchArray) => void];

const W = "([a-z_][a-z0-9_ ]*?)";

const RULES: Rule[] = [
  [/\b(blog|cms)\b/, (ctx) => TEMPLATES.blog!(ctx)],
  [/\b(shop|store|e-?commerce)\b/, (ctx) => TEMPLATES.shop!(ctx)],
  [
    /^rename (?:the )?(?:column )?(\w+)\.(\w+) to (\w+)$/,
    (ctx, m) => {
      const table = resolveTable(ctx, m[1]!);
      if (table) ctx.ops.push({ op: "renameColumn", table, column: m[2]!, to: snake(m[3]!) });
      else ctx.notes.push(`couldn't find table "${m[1]}"`);
    },
  ],
  [
    /^rename (?:the )?(?:table )?(\w+)(?: table)? to (\w+)$/,
    (ctx, m) => {
      const table = resolveTable(ctx, m[1]!);
      if (table) ctx.ops.push({ op: "renameTable", table, to: snake(m[2]!) });
      else ctx.notes.push(`couldn't find table "${m[1]}"`);
    },
  ],
  [
    /^(?:drop|remove|delete) (?:the )?(?:column )?(?:(\w+)\.(\w+)|(\w+) column from (?:the )?(\w+)(?: table)?)$/,
    (ctx, m) => {
      const tableWord = m[1] ?? m[4]!;
      const colName = m[2] ?? m[3]!;
      const t = ctx.schema.tables.find((t) => t.name === resolveTable(ctx, tableWord));
      const c = t?.columns.find((c) => sameName(c.name, colName));
      if (t && c) {
        ctx.ops.push(...dropColumnOps(ctx.schema, t.id, c.id));
        ctx.notes.push(`dropped ${t.name}.${c.name}`);
      } else ctx.notes.push(`couldn't find column ${tableWord}.${colName}`);
    },
  ],
  [
    /^(?:drop|remove|delete) (?:the )?(?:table )?(\w+)(?: table)?$/,
    (ctx, m) => {
      const t = ctx.schema.tables.find((t) => t.name === resolveTable(ctx, m[1]!));
      if (t) {
        ctx.ops.push(...dropTableOps(ctx.schema, t.id));
        ctx.notes.push(`dropped table ${t.name}`);
      } else ctx.notes.push(`couldn't find table "${m[1]}"`);
    },
  ],
  [
    new RegExp(`(?:many[- ]to[- ]many|n[-:]n|m[-:]n)(?: relationship| relation| link)?(?: between)? ${W} and ${W}$`),
    (ctx, m) => manyToMany(ctx, m[1]!, m[2]!),
  ],
  [
    new RegExp(`^${W} (?:and|&) ${W} (?:are|is) many[- ]to[- ]many$`),
    (ctx, m) => manyToMany(ctx, m[1]!, m[2]!),
  ],
  [
    /\btimestamps?\b.*\b(all|every|each)\b|\b(all|every|each)\b.*\btimestamps?\b/,
    (ctx) => {
      for (const t of entityTables(ctx))
        for (const name of ["created_at", "updated_at"])
          if (!t.columns.some((c) => c.name === name))
            ctx.ops.push({ op: "addColumn", table: t.name, column: inferColumn(ctx, name, true) });
      ctx.notes.push("added created_at/updated_at where missing");
    },
  ],
  [
    /\bsoft[- ]?delete/,
    (ctx) => {
      for (const t of entityTables(ctx))
        if (!t.columns.some((c) => c.name === "deleted_at"))
          ctx.ops.push({ op: "addColumn", table: t.name, column: inferColumn(ctx, "deleted_at", true) });
      ctx.notes.push("added nullable deleted_at columns for soft deletes");
    },
  ],
  [
    new RegExp(`^(?:each |every |a |an |one )?${W} (?:has|have|can have|owns?) (?:many|multiple|several) ${W}$`),
    (ctx, m) => hasMany(ctx, m[1]!, m[2]!),
  ],
  [
    new RegExp(`^(?:each |every |a |an )?${W} belongs? to (?:a |an |the |one )?${W}$`),
    (ctx, m) => hasMany(ctx, m[2]!, m[1]!),
  ],
  [
    new RegExp(
      `^(?:please )?(?:add|create|make|i need)(?: a| an| the)?(?: new)? (?:table (?:called |named |for )?${W}|${W} table)(?: with (.+))?$`,
    ),
    (ctx, m) => void addTable(ctx, m[1] ?? m[2]!, splitFields(m[3])),
  ],
  [
    new RegExp(`^(?:please )?(?:add|include|store)(?: a| an| the)? (.+?) (?:columns? |fields? )?(?:to|on|in|for)(?: the| each| every)? ${W}(?: table)?$`),
    (ctx, m) => addColumns(ctx, m[2]!, splitFields(m[1])),
  ],
];

export const MOCK_HELP =
  'Mock AI (MOCK_AI=1) understands simple requests such as "add a comments table with body and post_id", ' +
  '"add phone and avatar_url to users", "users have many posts", "many-to-many between posts and tags", ' +
  '"rename users to accounts", "drop table tags", "add timestamps to every table", "add soft delete" or "build a blog". ' +
  "Set an API key and AI_PROVIDER for full natural-language drafting.";

/** One table per MVP feature (plus users), so "generate the database from the requirements" works offline. */
function fromRequirements(ctx: Ctx, requirements: Requirements) {
  if (!resolveTable(ctx, "users")) addTable(ctx, "users", ["email", "name"]);
  for (const f of requirements.features.filter((f) => f.priority === "mvp"))
    if (!resolveTable(ctx, f.name)) addTable(ctx, f.name, ["user_id", "name"]);
}

export function mockDraft(schema: Schema, request: string, requirements?: Requirements): { reply: string; ops: Op[] } {
  const ctx: Ctx = { schema, tz: schema.dialect === "postgres", ops: [], notes: [], created: new Map() };
  if (requirements?.features.length && /\brequirements?\b/i.test(request)) {
    fromRequirements(ctx, requirements);
    const summary = ctx.notes.join("; ") || "no changes were needed";
    return { reply: `Mock draft from the requirements: ${summary}.`, ops: ctx.ops };
  }
  const clauses = request
    .toLowerCase()
    .split(/[\n;]+|\.\s+|\bthen\b|,\s*(?=(?:add|create|drop|remove|rename|link)\b)/)
    .map((c) => c.trim().replace(/[.!?]+$/, ""))
    .filter(Boolean);

  let understood = 0;
  for (const clause of clauses) {
    const rule = RULES.find(([re]) => re.test(clause));
    if (!rule) continue;
    understood++;
    rule[1](ctx, clause.match(rule[0])!);
  }

  if (understood === 0) return { reply: MOCK_HELP, ops: [] };
  const summary = ctx.notes.length ? ctx.notes.join("; ") : "no changes were needed";
  return {
    reply: `Mock draft: ${summary.charAt(0).toUpperCase()}${summary.slice(1)}.`,
    ops: ctx.ops,
  };
}

/**
 * Offline "Ask the schema": finds the tables named in the question, joins the
 * first two along their relation, and handles counts and "latest".
 */
export function mockAsk(schema: Schema, question: string): { sql: string; explanation: string } {
  if (schema.tables.length === 0) return { sql: "SELECT 1;", explanation: "The schema has no tables yet." };
  const quote = (name: string) =>
    /^[a-z_][a-z0-9_]*$/.test(name) && !isReservedWord(name)
      ? name
      : schema.dialect === "mysql"
        ? `\`${name}\``
        : `"${name}"`;
  const words = question.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const terms = [...words.slice(0, -1).map((w, i) => `${w}_${words[i + 1]}`), ...words];
  const mentioned: Table[] = [];
  for (const w of terms)
    for (const t of schema.tables)
      if (!mentioned.includes(t) && [w, pluralize(w), singularize(w)].some((c) => sameName(t.name, c)))
        mentioned.push(t);
  // Keep the order the tables appear in the question.
  mentioned.sort(
    (a, b) => question.toLowerCase().indexOf(singularize(a.name)) - question.toLowerCase().indexOf(singularize(b.name)),
  );

  const main = mentioned[0] ?? schema.tables[0]!;
  const unmatched =
    mentioned.length === 0
      ? " No table in the question matched, so this uses the first table. The mock AI only matches table names; set an API key for real answers."
      : "";
  const other = mentioned[1];
  const col = (t: Table, id: string | undefined) => t.columns.find((c) => c.id === id)?.name ?? "id";
  const pk = (t: Table) => col(t, t.primaryKey[0]);
  const label = (t: Table) => t.columns.find((c) => /^(name|title|email|username|slug)$/.test(c.name))?.name;
  const counting = /\b(how many|count|number of)\b/i.test(question);
  const latest = /\b(latest|recent|newest|last)\b/i.test(question) && main.columns.some((c) => c.name === "created_at");
  const rel = other
    ? schema.relations.find(
        (r) =>
          (r.from.tableId === main.id && r.to.tableId === other.id) ||
          (r.from.tableId === other.id && r.to.tableId === main.id),
      )
    : undefined;
  const a = main.name[0]!;
  const b = other && other.name[0] === a ? `${other.name[0]}2` : (other?.name[0] ?? "b");

  if (other && rel) {
    const alias = (id: string) => (id === main.id ? a : b);
    const fromT = rel.from.tableId === main.id ? main : other;
    const toT = rel.from.tableId === main.id ? other : main;
    const on = `${alias(fromT.id)}.${quote(col(fromT, rel.from.columnIds[0]))} = ${alias(toT.id)}.${quote(col(toT, rel.to.columnIds[0]))}`;
    const otherCols = [`${b}.${quote(pk(other))}`, ...(label(other) ? [`${b}.${quote(label(other)!)}`] : [])];
    if (counting) {
      const total = `${main.name}_count`;
      return {
        sql: [
          `SELECT ${otherCols.join(", ")}, COUNT(${a}.${quote(pk(main))}) AS ${quote(total)}`,
          `FROM ${quote(other.name)} ${b}`,
          `LEFT JOIN ${quote(main.name)} ${a} ON ${on}`,
          `GROUP BY ${otherCols.join(", ")}`,
          `ORDER BY ${quote(total)} DESC`,
          "LIMIT 20;",
        ].join("\n"),
        explanation: `Counts ${main.name} for each ${singularize(other.name)}, joined along ${rel.name}. (Mock AI)`,
      };
    }
    return {
      sql: [
        `SELECT ${a}.*, ${otherCols.at(-1)!}`,
        `FROM ${quote(main.name)} ${a}`,
        `JOIN ${quote(other.name)} ${b} ON ${on}`,
        ...(latest ? [`ORDER BY ${a}.created_at DESC`] : []),
        "LIMIT 50;",
      ].join("\n"),
      explanation: `Lists ${main.name} with their ${singularize(other.name)}, joined along ${rel.name}. (Mock AI)`,
    };
  }
  if (counting)
    return {
      sql: `SELECT COUNT(*) AS total\nFROM ${quote(main.name)};`,
      explanation: `Counts the rows in ${main.name}.${unmatched || " (Mock AI)"}`,
    };
  return {
    sql: [`SELECT *`, `FROM ${quote(main.name)}`, ...(latest ? ["ORDER BY created_at DESC"] : []), "LIMIT 50;"].join(
      "\n",
    ),
    explanation: `${latest ? "The most recent" : "Rows from"} ${main.name}. The mock AI only matches table names; set an API key for real answers.`,
  };
}

export function createMockProvider(): AiProvider {
  return {
    name: "mock",
    model: "mock-rules-v1",
    complete(req: CompletionRequest): Promise<string> {
      const { module, spec } = req.context;
      if (module && module !== "database" && spec)
        return Promise.resolve(JSON.stringify(mockModuleDraft(module, spec, req.context.request)));
      if (req.context.task === "ask")
        return Promise.resolve(JSON.stringify(mockAsk(req.context.schema, req.context.request)));
      return Promise.resolve(
        JSON.stringify(mockDraft(req.context.schema, req.context.request, req.context.requirements)),
      );
    },
  };
}
