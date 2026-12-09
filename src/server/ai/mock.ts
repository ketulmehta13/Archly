import { dropColumnOps, dropTableOps, typeToInput } from "@/core/ops/builders";
import type { ColumnSpec, ColumnTypeInput, Op } from "@/core/ops/types";
import { junctionInfo } from "@/core/schema/cardinality";
import { sameName, singularize } from "@/core/schema/naming";
import type { Schema } from "@/core/schema/types";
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
export function inferColumn(ctx: Ctx, name: string, existing: boolean): ColumnSpec {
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

export function mockDraft(schema: Schema, request: string): { reply: string; ops: Op[] } {
  const ctx: Ctx = { schema, tz: schema.dialect === "postgres", ops: [], notes: [], created: new Map() };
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

export function createMockProvider(): AiProvider {
  return {
    name: "mock",
    model: "mock-rules-v1",
    complete(req: CompletionRequest): Promise<string> {
      return Promise.resolve(JSON.stringify(mockDraft(req.context.schema, req.context.request)));
    },
  };
}
