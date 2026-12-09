import type { ColumnSpec, ColumnTypeInput, Op, OpOf } from "../ops/types";
import type { DefaultValue, Dialect, ReferentialAction } from "../schema/types";
import type { ParsedImport } from "./sql";

/**
 * Prisma schema → ops. Models become tables (honouring @@map / @map),
 * relation fields with `fields`/`references` become foreign keys, and
 * back-relation fields (`posts Post[]`) are dropped: they are implied.
 */

interface Attr {
  name: string;
  args: string;
}

interface RawField {
  name: string;
  type: string;
  optional: boolean;
  list: boolean;
  attrs: Attr[];
  doc?: string;
}

interface RawModel {
  name: string;
  fields: RawField[];
  blockAttrs: Attr[];
}

/** Reads `@a @b(x, y: [1, 2]) @@c(...)` with balanced parentheses. */
function readAttrs(s: string): Attr[] {
  const out: Attr[] = [];
  let i = 0;
  while (i < s.length) {
    const at = s.indexOf("@", i);
    if (at === -1) break;
    let j = at;
    while (s[j] === "@") j++;
    const m = /^[A-Za-z_][\w.]*/.exec(s.slice(j));
    if (!m) {
      i = j;
      continue;
    }
    j += m[0].length;
    let args = "";
    if (s[j] === "(") {
      let depth = 0;
      const startArgs = j + 1;
      let inStr = false;
      for (; j < s.length; j++) {
        const ch = s[j];
        if (ch === '"' && s[j - 1] !== "\\") inStr = !inStr;
        if (inStr) continue;
        if (ch === "(") depth++;
        if (ch === ")" && --depth === 0) break;
      }
      args = s.slice(startArgs, j);
      j++;
    }
    out.push({ name: s.slice(at, at + (s[at + 1] === "@" ? 2 : 1)) + m[0], args });
    i = j;
  }
  return out;
}

/** Top-level comma split that respects [], () and strings. */
function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inStr = false;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '"' && s[i - 1] !== "\\") inStr = !inStr;
    if (!inStr) {
      if (ch === "(" || ch === "[") depth++;
      if (ch === ")" || ch === "]") depth--;
      if (ch === "," && depth === 0) {
        out.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function argsOf(a: Attr | undefined): { positional: string[]; named: Record<string, string> } {
  const positional: string[] = [];
  const named: Record<string, string> = {};
  for (const part of splitArgs(a?.args ?? "")) {
    const m = /^([A-Za-z_]\w*)\s*:\s*([\s\S]*)$/.exec(part);
    if (m) named[m[1]!] = m[2]!.trim();
    else positional.push(part);
  }
  return { positional, named };
}

const unquote = (s: string | undefined) => (s && /^".*"$/.test(s) ? JSON.parse(s) as string : s);
const list = (s: string | undefined) =>
  (s ?? "")
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((x) => x.trim().replace(/\(.*\)$/, ""))
    .filter(Boolean);

const ACTION: Record<string, ReferentialAction> = {
  Cascade: "cascade",
  Restrict: "restrict",
  SetNull: "setNull",
  SetDefault: "setDefault",
  NoAction: "noAction",
};

function parseBlocks(src: string) {
  const models: RawModel[] = [];
  const enums: { name: string; dbName: string; values: string[] }[] = [];
  let dialect: Dialect | undefined;

  const lines = src.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!.trim();
    const head = /^(model|enum|datasource|generator|view|type)\s+(\w+)\s*\{/.exec(line);
    i++;
    if (!head) continue;
    const body: string[] = [];
    while (i < lines.length && lines[i]!.trim() !== "}") body.push(lines[i++]!);
    i++;
    const [, kind, name] = head as unknown as [string, string, string];

    if (kind === "datasource") {
      const provider = /provider\s*=\s*"(\w+)"/.exec(body.join("\n"))?.[1];
      if (provider === "mysql") dialect = "mysql";
      else if (provider === "postgresql" || provider === "postgres") dialect = "postgres";
    } else if (kind === "enum") {
      const values: string[] = [];
      let dbName = name;
      for (const raw of body) {
        const l = raw.replace(/\/\/.*$/, "").trim();
        if (!l) continue;
        const attrs = readAttrs(l);
        const blockMap = attrs.find((a) => a.name === "@@map");
        if (blockMap) {
          dbName = unquote(argsOf(blockMap).positional[0]) ?? name;
          continue;
        }
        const value = /^(\w+)/.exec(l)?.[1];
        const mapped = attrs.find((a) => a.name === "@map");
        if (value) values.push(mapped ? (unquote(argsOf(mapped).positional[0]) ?? value) : value);
      }
      enums.push({ name, dbName, values });
    } else if (kind === "model") {
      const model: RawModel = { name, fields: [], blockAttrs: [] };
      let doc: string | undefined;
      for (const raw of body) {
        const t = raw.trim();
        if (t.startsWith("///")) {
          doc = t.slice(3).trim();
          continue;
        }
        const l = t.replace(/\s\/\/.*$/, "").replace(/^\/\/.*$/, "").trim();
        if (!l) continue;
        if (l.startsWith("@@")) {
          model.blockAttrs.push(...readAttrs(l));
          continue;
        }
        const m = /^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/.exec(l);
        if (!m) continue;
        model.fields.push({ name: m[1]!, type: m[2]!, list: !!m[3], optional: !!m[4], attrs: readAttrs(m[5]!), doc });
        doc = undefined;
      }
      models.push(model);
    }
  }
  return { models, enums, dialect };
}

function scalarType(f: RawField): ColumnTypeInput | null {
  const db = f.attrs.find((a) => a.name.startsWith("@db."));
  const native = db?.name.slice(4);
  const nums = (db?.args ?? "").split(",").map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x));
  switch (f.type) {
    case "String":
      if (native === "Uuid" || (native === "Char" && nums[0] === 36)) return { kind: "uuid" };
      if (native === "VarChar" || native === "Char") return { kind: "string", length: nums[0] ?? 191 };
      if (native === "Text" || native === "LongText" || native === "MediumText" || !native) {
        const def = f.attrs.find((a) => a.name === "@default")?.args.trim();
        if (!native && (def === "uuid()" || def === "uuid(4)" || def === "uuid(7)")) return { kind: "uuid" };
        return { kind: "text" };
      }
      return { kind: "text" };
    case "Int":
      return native === "SmallInt" || native === "TinyInt" ? { kind: "smallint" } : { kind: "int" };
    case "BigInt":
      return { kind: "bigint" };
    case "Float":
      return native === "Real" || native === "Float" ? { kind: "float" } : { kind: "double" };
    case "Decimal":
      return { kind: "decimal", precision: nums[0] ?? 12, scale: nums[1] ?? 2 };
    case "Boolean":
      return { kind: "boolean" };
    case "DateTime":
      if (native === "Date") return { kind: "date" };
      if (native === "Time" || native === "Timetz") return { kind: "time" };
      return { kind: "timestamp", withTimezone: native === "Timestamptz" };
    case "Json":
      return { kind: "json" };
    case "Bytes":
      return { kind: "binary" };
  }
  return null;
}

function parseDefault(f: RawField, isEnum: boolean, warn: (m: string) => void, where: string): DefaultValue | undefined {
  const a = f.attrs.find((x) => x.name === "@default");
  if (!a) return undefined;
  const v = a.args.trim();
  if (v === "now()") return { kind: "now" };
  if (/^uuid\(\d*\)$/.test(v) || v === 'dbgenerated("gen_random_uuid()")') return { kind: "uuid" };
  if (v === "autoincrement()") return { kind: "autoincrement" };
  if (v === "true" || v === "false") return { kind: "literal", value: v === "true" };
  if (/^-?\d+(\.\d+)?$/.test(v)) return { kind: "literal", value: Number(v) };
  if (/^".*"$/.test(v)) return { kind: "literal", value: JSON.parse(v) as string };
  if (isEnum && /^\w+$/.test(v)) return { kind: "literal", value: v };
  warn(`${where}: default ${v} is not portable and was dropped.`);
  return undefined;
}

export function parsePrisma(src: string, dialectHint?: Dialect): ParsedImport {
  const warnings: string[] = [];
  const warn = (m: string) => warnings.push(m);
  const { models, enums, dialect } = parseBlocks(src);
  if (models.length === 0 && enums.length === 0) warn("No model or enum blocks found.");

  const enumDb = new Map(enums.map((e) => [e.name, e]));
  const tableOf = new Map<string, string>();
  const columnOf = new Map<string, Map<string, string>>();
  for (const m of models) {
    const map = m.blockAttrs.find((a) => a.name === "@@map");
    tableOf.set(m.name, unquote(argsOf(map).positional[0]) ?? m.name);
    columnOf.set(
      m.name,
      new Map(
        m.fields.map((f) => {
          const fm = f.attrs.find((a) => a.name === "@map");
          return [f.name, unquote(argsOf(fm).positional[0]) ?? f.name];
        }),
      ),
    );
  }

  const enumOps: OpOf<"addEnum">[] = enums.map((e) => ({ op: "addEnum", name: e.dbName, values: e.values }));
  const tables: OpOf<"addTable">[] = [];
  const indexes: OpOf<"addIndex">[] = [];
  const relations: OpOf<"addRelation">[] = [];

  for (const m of models) {
    const table = tableOf.get(m.name)!;
    const cols = columnOf.get(m.name)!;
    const colName = (f: string) => cols.get(f) ?? f;
    const columns: ColumnSpec[] = [];
    let primaryKey: string[] = [];

    for (const f of m.fields) {
      const where = `${m.name}.${f.name}`;
      if (tableOf.has(f.type)) {
        const rel = f.attrs.find((a) => a.name === "@relation");
        const { named, positional } = argsOf(rel);
        if (!named.fields || !named.references) continue; // back-relation side
        const target = f.type;
        const targetCols = columnOf.get(target)!;
        const name = unquote(named.map) ?? unquote(named.name) ?? unquote(positional[0]);
        relations.push({
          op: "addRelation",
          ...(name ? { name } : {}),
          from: { table, columns: list(named.fields).map(colName) },
          to: { table: tableOf.get(target)!, columns: list(named.references).map((r) => targetCols.get(r) ?? r) },
          ...(named.onDelete && ACTION[named.onDelete] ? { onDelete: ACTION[named.onDelete] } : {}),
          ...(named.onUpdate && ACTION[named.onUpdate] ? { onUpdate: ACTION[named.onUpdate] } : {}),
        });
        continue;
      }
      if (f.attrs.some((a) => a.name === "@ignore")) continue;

      const e = enumDb.get(f.type);
      let type: ColumnTypeInput | null = e ? { kind: "enum", enum: e.dbName } : scalarType(f);
      if (!type) {
        warn(`${where}: unknown type ${f.type}; imported as text.`);
        type = { kind: "text" };
      }
      if (f.list) {
        warn(`${where}: list field imported as json.`);
        type = { kind: "json" };
      }
      const col: ColumnSpec = { name: colName(f.name), type, nullable: f.optional };
      const def = parseDefault(f, !!e, warn, where);
      if (def) col.default = def;
      if (f.attrs.some((a) => a.name === "@unique")) col.unique = true;
      if (f.attrs.some((a) => a.name === "@id")) {
        primaryKey = [col.name];
        col.nullable = false;
      }
      if (f.doc) col.comment = f.doc.slice(0, 1000);
      columns.push(col);
    }

    for (const a of m.blockAttrs) {
      const { positional, named } = argsOf(a);
      const fields = list(named.fields ?? positional[0]).map(colName);
      const name = unquote(named.map) ?? unquote(named.name);
      if (a.name === "@@id") primaryKey = fields;
      else if (a.name === "@@unique" || a.name === "@@index")
        indexes.push({ op: "addIndex", table, columns: fields, ...(a.name === "@@unique" ? { unique: true } : {}), ...(name ? { name } : {}) });
    }
    for (const k of primaryKey) {
      const col = columns.find((c) => c.name === k);
      if (col) col.nullable = false;
    }
    if (columns.length === 0) {
      warn(`Skipped model ${m.name}: no scalar fields.`);
      continue;
    }
    tables.push({ op: "addTable", name: table, columns, ...(primaryKey.length ? { primaryKey } : {}) });
  }

  const ops: Op[] = [...enumOps, ...tables, ...indexes, ...relations];
  return { dialect: dialectHint ?? dialect ?? "postgres", ops, warnings };
}
