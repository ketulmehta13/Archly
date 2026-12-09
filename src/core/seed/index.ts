import { quoteIdent, quoteString } from "@/core/codegen/sql";
import { singularize } from "@/core/schema/naming";
import type { Column, Id, Relation, Schema, Table } from "@/core/schema/types";

/**
 * Deterministic seed data. Values come from column names and types ("email",
 * "price", enums, timestamps…), foreign keys point at generated parent rows,
 * and unique and composite keys are respected. The same schema and seed always
 * produce the same rows. Tables are emitted parents first so the INSERTs run
 * top to bottom.
 */

export type SeedValue = string | number | boolean | null | Record<string, unknown>;
export interface SeedTable {
  table: string;
  columns: string[];
  rows: SeedValue[][];
}
export interface SeedResult {
  tables: SeedTable[];
  notes: string[];
}
export interface SeedOptions {
  /** Rows per table (junction tables may get fewer). Default 10, max 1000. */
  rows?: number;
  seed?: number;
}

export const MAX_SEED_ROWS = 1000;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Ada", "Grace", "Alan", "Linus", "Margaret", "Ken", "Barbara", "Dennis", "Radia", "Edsger", "Frances", "Tim", "Hedy", "Guido", "Sophie", "Yukihiro", "Anita", "Bjarne", "Katherine", "James"];
const LAST = ["Lovelace", "Hopper", "Turing", "Torvalds", "Hamilton", "Thompson", "Liskov", "Ritchie", "Perlman", "Dijkstra", "Allen", "Berners-Lee", "Lamarr", "van Rossum", "Wilson", "Matsumoto", "Borg", "Stroustrup", "Johnson", "Gosling"];
const ADJ = ["Swift", "Quiet", "Bright", "Bold", "Clever", "Golden", "Silver", "Rapid", "Gentle", "Lucky", "Modern", "Classic", "Urban", "Sunny", "Crisp"];
const NOUN = ["Harbor", "Summit", "Forest", "River", "Canyon", "Meadow", "Falcon", "Comet", "Atlas", "Beacon", "Orchard", "Lantern", "Prairie", "Glacier", "Willow"];
const WORDS = "the quick data model keeps every order linked to its customer while indexes make lookups fast and migrations stay safe to run in production with clear reviews".split(" ");
const CITIES = ["Lisbon", "Austin", "Toronto", "Berlin", "Osaka", "Nairobi", "Pune", "Melbourne", "Bogotá", "Oslo"];
const COUNTRIES = [["Portugal", "PT"], ["United States", "US"], ["Canada", "CA"], ["Germany", "DE"], ["Japan", "JP"], ["Kenya", "KE"], ["India", "IN"], ["Australia", "AU"], ["Colombia", "CO"], ["Norway", "NO"]] as const;
const COMPANY_SUFFIX = ["Labs", "Systems", "Works", "Studio", "Group", "Collective"];
const PERSON_TABLE = /(user|customer|person|people|author|member|employee|contact|student|patient|guest|staff|client|owner|account_holder|agent)/;
const ORG_TABLE = /(compan|organi[sz]ation|tenant|team|workspace|vendor|supplier|brand|org\b|orgs\b)/;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

interface Ctx {
  rand: () => number;
  pick: <T>(xs: readonly T[]) => T;
  int: (min: number, max: number) => number;
}

function uuid(ctx: Ctx): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(ctx.rand() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  const h = hex.join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function timestamp(ctx: Ctx, base?: number): { text: string; ms: number } {
  const start = Date.UTC(2025, 0, 1);
  const ms = base ?? start + Math.floor(ctx.rand() * 540) * 86_400_000 + ctx.int(0, 86_399) * 1000;
  const d = new Date(ms);
  return {
    ms,
    text: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`,
  };
}

function sentence(ctx: Ctx, words: number): string {
  const s = Array.from({ length: words }, () => ctx.pick(WORDS)).join(" ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}

/** A plausible value for a non-key column, from its name and type. */
function valueFor(ctx: Ctx, schema: Schema, table: Table, col: Column, i: number, row: Map<string, SeedValue>): SeedValue {
  const n = col.name.toLowerCase();
  const t = col.type;
  const person = PERSON_TABLE.test(table.name.toLowerCase());
  const first = FIRST[(i * 7 + 3) % FIRST.length]!;
  const last = LAST[(i * 11 + 5) % LAST.length]!;

  switch (t.kind) {
    case "enum": {
      const en = schema.enums.find((e) => e.id === t.enumId);
      return en && en.values.length ? ctx.pick(en.values) : null;
    }
    case "boolean":
      return /active|enabled|verified|published|visible|available/.test(n) ? ctx.rand() < 0.8 : ctx.rand() < 0.4;
    case "uuid":
      return uuid(ctx);
    case "date": {
      if (/birth|dob/.test(n)) return `${ctx.int(1960, 2005)}-${pad(ctx.int(1, 12))}-${pad(ctx.int(1, 28))}`;
      return timestamp(ctx).text.slice(0, 10);
    }
    case "time":
      return `${pad(ctx.int(8, 19))}:${pad(ctx.pick([0, 15, 30, 45]))}:00`;
    case "timestamp": {
      const created = row.get("__created_ms") as number | undefined;
      if (/updated|modified|last_/.test(n) && created !== undefined)
        return timestamp(ctx, created + ctx.int(0, 30) * 86_400_000 + ctx.int(0, 86_399) * 1000).text;
      if (/deleted|archived|cancel/.test(n)) return null;
      const ts = timestamp(ctx);
      if (/created/.test(n)) row.set("__created_ms", ts.ms);
      return ts.text;
    }
    case "json":
      return /tag|list|items/.test(n) ? { items: [ctx.pick(WORDS), ctx.pick(WORDS)] } : { source: "seed", version: ctx.int(1, 3) };
    case "binary":
      return col.nullable ? null : "";
    case "smallint":
    case "int":
    case "bigint":
    case "float":
    case "double":
    case "decimal": {
      const scale = t.kind === "decimal" ? t.scale : t.kind === "float" || t.kind === "double" ? 2 : 0;
      const cap = t.kind === "decimal" ? 10 ** (t.precision - t.scale) - 1 : t.kind === "smallint" ? 32_000 : 1_000_000;
      let v: number;
      if (/price|amount|total|cost|balance|salary|fee|subtotal|revenue/.test(n)) v = ctx.int(1, 500) + ctx.int(0, 99) / 100;
      else if (/stock|inventory/.test(n)) v = ctx.int(0, 200);
      else if (/quantity|qty|count|seats|capacity|guests/.test(n)) v = ctx.int(1, 20);
      else if (/rating|stars|score/.test(n)) v = ctx.int(1, 5);
      else if (/age/.test(n)) v = ctx.int(18, 80);
      else if (/year/.test(n)) v = ctx.int(1990, 2026);
      else if (/position|sort|order|rank|seq/.test(n)) v = i + 1;
      else if (/percent|discount|rate/.test(n)) v = ctx.int(0, 50);
      else if (/^(lat|latitude)$/.test(n)) v = ctx.int(-60, 70) + ctx.rand();
      else if (/^(lng|lon|long|longitude)$/.test(n)) v = ctx.int(-180, 179) + ctx.rand();
      else if (/duration|minutes/.test(n)) v = ctx.pick([15, 30, 45, 60, 90]);
      else v = ctx.int(1, 1000);
      v = Math.min(v, cap);
      return scale ? Number(v.toFixed(Math.min(scale, 2))) : Math.round(v);
    }
    case "string":
    case "text": {
      const max = t.kind === "string" ? t.length : 10_000;
      const fit = (s: string) => s.slice(0, max);
      const country = COUNTRIES[i % COUNTRIES.length]!;
      if (/e_?mail/.test(n)) return fit(`${first}.${last}${i + 1}@example.com`.toLowerCase().replace(/[^a-z0-9.@-]/g, ""));
      if (n === "first_name" || n === "firstname" || n === "given_name") return fit(first);
      if (n === "last_name" || n === "lastname" || n === "surname" || n === "family_name") return fit(last);
      if (/user_?name|handle|login|nickname/.test(n)) return fit(`${first}${last}${i + 1}`.toLowerCase().replace(/[^a-z0-9]/g, ""));
      if (/password|hash|token|secret|digest/.test(n)) return fit(Array.from({ length: 40 }, () => Math.floor(ctx.rand() * 16).toString(16)).join(""));
      if (/phone|mobile|fax/.test(n)) return fit(`+1-555-01${pad(i % 100)}`);
      if (/avatar|image|photo|picture|logo/.test(n)) return fit(`https://example.com/images/${table.name}/${i + 1}.jpg`);
      if (/url|website|link|homepage/.test(n)) return fit(`https://example.com/${singularize(table.name)}/${i + 1}`);
      if (/slug/.test(n)) return fit(`${ctx.pick(ADJ)}-${ctx.pick(NOUN)}-${i + 1}`.toLowerCase());
      if (/country_?code/.test(n)) return fit(country[1]);
      if (/country/.test(n)) return fit(country[0]);
      if (/city|town/.test(n)) return fit(CITIES[i % CITIES.length]!);
      if (/state|province|region/.test(n) && !/status/.test(n)) return fit(ctx.pick(["CA", "NY", "TX", "ON", "BY"]));
      if (/zip|postal|postcode/.test(n)) return fit(String(ctx.int(10000, 99999)));
      if (/address|street|line_?1/.test(n)) return fit(`${ctx.int(1, 999)} ${ctx.pick(NOUN)} Street`);
      if (/line_?2/.test(n)) return col.nullable ? null : fit(`Suite ${ctx.int(1, 400)}`);
      if (/currency/.test(n)) return fit(ctx.pick(["USD", "EUR", "GBP", "INR", "JPY"]));
      if (/locale|language|lang/.test(n)) return fit(ctx.pick(["en", "de", "pt", "ja", "hi"]));
      if (/timezone|time_zone|tz/.test(n)) return fit(ctx.pick(["UTC", "Europe/Lisbon", "America/New_York", "Asia/Kolkata"]));
      if (/color|colour/.test(n)) return fit(`#${Math.floor(ctx.rand() * 0xffffff).toString(16).padStart(6, "0")}`);
      if (/ip_?addr|^ip$/.test(n)) return fit(`192.0.2.${ctx.int(1, 254)}`);
      if (/sku|code|reference|ref$|number$/.test(n)) return fit(`${n.slice(0, 3).toUpperCase()}-${String(1000 + i)}-${ctx.int(10, 99)}`);
      if (/status|state/.test(n)) return fit(ctx.pick(["active", "pending", "inactive"]));
      if (/role/.test(n)) return fit(ctx.pick(["admin", "member", "viewer"]));
      if (/type|kind|category|plan|tier/.test(n)) return fit(ctx.pick(["standard", "premium", "basic"]));
      if (/title|subject|headline|label|heading/.test(n)) return fit(titleCase(`${ctx.pick(ADJ)} ${ctx.pick(NOUN)} ${ctx.pick(["guide", "notes", "update", "plan", "story"])}`));
      if (/description|body|content|bio|notes?$|comment|summary|message|text|details|about/.test(n))
        return fit(t.kind === "text" ? `${sentence(ctx, 10)} ${sentence(ctx, 8)}` : sentence(ctx, 6));
      if (/name/.test(n)) {
        if (person || /full_?name|display_?name|contact_?name/.test(n)) return fit(`${first} ${last}`);
        if (ORG_TABLE.test(table.name.toLowerCase()) || /company|org/.test(n)) return fit(`${ctx.pick(NOUN)} ${ctx.pick(COMPANY_SUFFIX)}`);
        return fit(`${ctx.pick(ADJ)} ${ctx.pick(NOUN)}`);
      }
      return fit(`${singularize(table.name)} ${col.name.replace(/_/g, " ")} ${i + 1}`);
    }
  }
}

/** Parents before children (self-references ignored); cycles fall back to schema order. */
function insertionOrder(schema: Schema): { order: Table[]; cyclic: Set<Id> } {
  const deps = new Map(schema.tables.map((t) => [t.id, new Set<Id>()]));
  for (const r of schema.relations) if (r.from.tableId !== r.to.tableId) deps.get(r.from.tableId)?.add(r.to.tableId);
  const order: Table[] = [];
  const done = new Set<Id>();
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const t of schema.tables)
      if (!done.has(t.id) && [...deps.get(t.id)!].every((d) => done.has(d))) {
        order.push(t);
        done.add(t.id);
        progressed = true;
      }
  }
  const cyclic = new Set(schema.tables.filter((t) => !done.has(t.id)).map((t) => t.id));
  for (const t of schema.tables) if (!done.has(t.id)) order.push(t);
  return { order, cyclic };
}

export function generateSeed(schema: Schema, options: SeedOptions = {}): SeedResult {
  const count = Math.max(1, Math.min(MAX_SEED_ROWS, Math.floor(options.rows ?? 10)));
  const rand = mulberry32(options.seed ?? 42);
  const ctx: Ctx = {
    rand,
    pick: (xs) => xs[Math.floor(rand() * xs.length)]!,
    int: (min, max) => min + Math.floor(rand() * (max - min + 1)),
  };
  const notes: string[] = [];
  const { order, cyclic } = insertionOrder(schema);
  if (cyclic.size)
    notes.push(
      `Circular foreign keys between ${[...cyclic].map((id) => schema.tables.find((t) => t.id === id)!.name).join(", ")}: nullable references in the cycle are left empty.`,
    );

  /** Generated rows by table id, keyed by column id. */
  const generated = new Map<Id, Map<Id, SeedValue>[]>();
  const fkOf = (t: Table) => schema.relations.filter((r) => r.from.tableId === t.id);
  const tables: SeedTable[] = [];

  for (const table of order) {
    const relations = fkOf(table);
    const fkCols = new Map<Id, { rel: Relation; k: number }>();
    for (const rel of relations) rel.from.columnIds.forEach((c, k) => fkCols.set(c, { rel, k }));
    const uniqueSets = [
      ...(table.primaryKey.length > 1 ? [table.primaryKey] : []),
      ...table.indexes.filter((ix) => ix.unique && ix.columns.length > 1).map((ix) => ix.columns),
    ];
    const singleUnique = new Set([
      ...table.columns.filter((c) => c.unique).map((c) => c.id),
      ...(table.primaryKey.length === 1 ? table.primaryKey : []),
      ...table.indexes.filter((ix) => ix.unique && ix.columns.length === 1).map((ix) => ix.columns[0]!),
    ]);
    const seenUnique = new Map<string, Set<string>>();
    const rows: Map<Id, SeedValue>[] = [];
    generated.set(table.id, rows);
    let fkShortfall = false;

    for (let i = 0, attempts = 0; rows.length < count && attempts < count * 4; attempts++, i = rows.length) {
      const row = new Map<Id, SeedValue>();
      const meta = new Map<string, SeedValue>();
      // Foreign keys first: one parent row per relation keeps multi-column FKs consistent.
      for (const rel of relations) {
        const self = rel.to.tableId === table.id;
        const parentRows = self ? rows : generated.get(rel.to.tableId);
        const nullable = rel.from.columnIds.every((c) => table.columns.find((x) => x.id === c)?.nullable);
        const uniqueFk = rel.from.columnIds.length === 1 && singleUnique.has(rel.from.columnIds[0]!);
        let parent: Map<Id, SeedValue> | undefined;
        if (parentRows?.length && !(nullable && (self ? ctx.rand() < 0.5 : ctx.rand() < 0.15))) {
          parent = uniqueFk ? parentRows[i] : parentRows[ctx.int(0, parentRows.length - 1)];
        }
        if (!parent && !nullable) fkShortfall = true;
        rel.from.columnIds.forEach((c, k) => row.set(c, parent ? (parent.get(rel.to.columnIds[k]!) ?? null) : null));
      }
      if (fkShortfall && !relations.every((r) => r.to.tableId === table.id)) break;
      fkShortfall = false;

      for (const col of table.columns) {
        if (fkCols.has(col.id)) continue;
        let v: SeedValue;
        if (col.default?.kind === "autoincrement" || (table.primaryKey.length === 1 && table.primaryKey[0] === col.id && ["int", "bigint", "smallint"].includes(col.type.kind)))
          v = i + 1;
        else if (col.default?.kind === "uuid") v = uuid(ctx);
        else if (col.nullable && !/created|updated/.test(col.name) && ctx.rand() < 0.1) v = null;
        else v = valueFor(ctx, schema, table, col, i, meta);
        if (singleUnique.has(col.id) && v !== null) {
          const seen = seenUnique.get(col.id) ?? new Set<string>();
          seenUnique.set(col.id, seen);
          if (seen.has(JSON.stringify(v))) v = typeof v === "number" ? i + 1 : typeof v === "string" ? `${v}-${i + 1}` : v;
          seen.add(JSON.stringify(v));
        }
        row.set(col.id, v);
      }

      // Composite keys: skip rows that repeat a combination.
      const dup = uniqueSets.some((set) => {
        const key = JSON.stringify(set.map((c) => row.get(c)));
        const seen = seenUnique.get(set.join()) ?? new Set<string>();
        seenUnique.set(set.join(), seen);
        if (seen.has(key)) return true;
        seen.add(key);
        return false;
      });
      if (!dup) rows.push(row);
    }

    if (rows.length < count)
      notes.push(
        `${table.name}: ${rows.length} of ${count} rows (limited by its ${uniqueSets.length ? "unique keys" : "required parent rows"}).`,
      );
    tables.push({
      table: table.name,
      columns: table.columns.map((c) => c.name),
      rows: rows.map((r) => table.columns.map((c) => r.get(c.id) ?? null)),
    });
  }
  return { tables, notes };
}

function sqlLiteral(v: SeedValue): string {
  if (v === null) return "NULL";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return quoteString(v);
  return quoteString(JSON.stringify(v));
}

export function seedToSql(schema: Schema, seed: SeedResult): string {
  const q = (name: string) => quoteIdent(schema.dialect, name);
  const out = [`-- Seed data generated by DraftDB (${schema.dialect === "mysql" ? "MySQL" : "PostgreSQL"}).`];
  for (const n of seed.notes) out.push(`-- Note: ${n}`);
  for (const t of seed.tables) {
    if (t.rows.length === 0) continue;
    for (let start = 0; start < t.rows.length; start += 500) {
      const chunk = t.rows.slice(start, start + 500);
      out.push(
        "",
        `INSERT INTO ${q(t.table)} (${t.columns.map(q).join(", ")}) VALUES`,
        chunk.map((r, i) => `  (${r.map(sqlLiteral).join(", ")})${i === chunk.length - 1 ? ";" : ","}`).join("\n"),
      );
    }
  }
  return `${out.join("\n")}\n`;
}

export function seedToJson(seed: SeedResult): string {
  const obj: Record<string, Record<string, SeedValue>[]> = {};
  for (const t of seed.tables) obj[t.table] = t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]!])));
  return `${JSON.stringify(obj, null, 2)}\n`;
}
