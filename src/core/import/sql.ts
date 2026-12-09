import type { ColumnSpec, ColumnTypeInput, Op, OpOf } from "../ops/types";
import type { DefaultValue, Dialect, ReferentialAction } from "../schema/types";

/**
 * A tolerant parser for the DDL subset that schema dumps actually contain:
 * CREATE TABLE / TYPE … AS ENUM / [UNIQUE] INDEX, ALTER TABLE … ADD
 * [CONSTRAINT] FOREIGN KEY / UNIQUE / PRIMARY KEY, and COMMENT ON COLUMN.
 *
 * It never executes anything: SQL is tokenised and turned into ops, which go
 * through the same validation as every other edit. Every other statement
 * (INSERT, SET, GRANT, …) is skipped with a warning.
 */

export interface ParsedImport {
  dialect: Dialect;
  ops: Op[];
  warnings: string[];
}

type Tok = { t: "id" | "qid" | "str" | "num" | "sym"; v: string };

function tokenize(sql: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i]!;
    if (/\s/.test(ch)) {
      i++;
    } else if ((ch === "-" && sql[i + 1] === "-") || ch === "#") {
      while (i < n && sql[i] !== "\n") i++;
    } else if (ch === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? n : end + 2;
    } else if (ch === "[" && sql[i + 1] === "]") {
      out.push({ t: "sym", v: "[" }, { t: "sym", v: "]" });
      i += 2;
    } else if (ch === "'" || ch === '"' || ch === "`" || ch === "[") {
      const close = ch === "[" ? "]" : ch;
      let j = i + 1;
      let v = "";
      while (j < n) {
        if (sql[j] === close) {
          if (close !== "]" && sql[j + 1] === close) {
            v += close;
            j += 2;
            continue;
          }
          break;
        }
        if (ch === "'" && sql[j] === "\\" && j + 1 < n) {
          v += sql[j + 1];
          j += 2;
          continue;
        }
        v += sql[j];
        j++;
      }
      out.push({ t: ch === "'" ? "str" : "qid", v });
      i = j + 1;
    } else if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(sql[j]!)) j++;
      out.push({ t: "id", v: sql.slice(i, j) });
      i = j;
    } else if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(sql[i + 1] ?? ""))) {
      let j = i + 1;
      while (j < n && /[0-9.eE]/.test(sql[j]!)) j++;
      out.push({ t: "num", v: sql.slice(i, j) });
      i = j;
    } else if (ch === ":" && sql[i + 1] === ":") {
      out.push({ t: "sym", v: "::" });
      i += 2;
    } else if (ch === "$") {
      // Dollar-quoted body (functions): skip it whole.
      const m = /^\$[A-Za-z0-9_]*\$/.exec(sql.slice(i, i + 64));
      if (m) {
        const end = sql.indexOf(m[0], i + m[0].length);
        out.push({ t: "str", v: "" });
        i = end === -1 ? n : end + m[0].length;
      } else i++;
    } else {
      out.push({ t: "sym", v: ch });
      i++;
    }
  }
  return out;
}

function splitStatements(toks: Tok[]): Tok[][] {
  const out: Tok[][] = [];
  let cur: Tok[] = [];
  for (const tk of toks) {
    if (tk.t === "sym" && tk.v === ";") {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push(tk);
  }
  if (cur.length) out.push(cur);
  return out;
}

class Cursor {
  i = 0;
  constructor(readonly toks: Tok[]) {}
  peek(k = 0) {
    return this.toks[this.i + k];
  }
  done() {
    return this.i >= this.toks.length;
  }
  next() {
    return this.toks[this.i++];
  }
  is(word: string, k = 0) {
    const tk = this.peek(k);
    return !!tk && tk.t === "id" && tk.v.toLowerCase() === word;
  }
  isSym(s: string, k = 0) {
    const tk = this.peek(k);
    return !!tk && tk.t === "sym" && tk.v === s;
  }
  isName(k = 0) {
    const tk = this.peek(k);
    return !!tk && (tk.t === "id" || tk.t === "qid");
  }
  accept(...words: string[]) {
    if (words.every((w, k) => this.is(w, k))) {
      this.i += words.length;
      return true;
    }
    return false;
  }
  acceptSym(s: string) {
    if (this.isSym(s)) {
      this.i++;
      return true;
    }
    return false;
  }
  expectSym(s: string) {
    if (!this.acceptSym(s)) throw new Error(`expected "${s}"`);
  }
  ident(): string {
    const tk = this.next();
    if (!tk || (tk.t !== "id" && tk.t !== "qid")) throw new Error("expected a name");
    return tk.v;
  }
  /** `a.b.c` → `c` (schema prefixes are dropped). */
  qualifiedName(): string {
    let name = this.ident();
    while (this.isSym(".")) {
      this.i++;
      name = this.ident();
    }
    return name;
  }
  /** Skips a balanced parenthesised group if one starts here. */
  skipGroup() {
    if (!this.isSym("(")) return;
    let depth = 0;
    do {
      const tk = this.next();
      if (tk?.t === "sym" && tk.v === "(") depth++;
      if (tk?.t === "sym" && tk.v === ")") depth--;
    } while (depth > 0 && !this.done());
  }
  /** `(a, b(10), "c" DESC)` → names, ignoring length / order modifiers. */
  nameList(): string[] {
    this.expectSym("(");
    const names: string[] = [];
    while (!this.done() && !this.isSym(")")) {
      names.push(this.ident());
      this.skipGroup();
      while (!this.done() && !this.isSym(",") && !this.isSym(")")) this.next();
      this.acceptSym(",");
    }
    this.expectSym(")");
    return names;
  }
  /** Splits a parenthesised body into its top-level comma-separated parts. */
  parts(): Tok[][] {
    this.expectSym("(");
    const parts: Tok[][] = [];
    let cur: Tok[] = [];
    let depth = 0;
    while (!this.done()) {
      const tk = this.next()!;
      if (tk.t === "sym" && tk.v === "(") depth++;
      if (tk.t === "sym" && tk.v === ")") {
        if (depth === 0) break;
        depth--;
      }
      if (depth === 0 && tk.t === "sym" && tk.v === ",") {
        parts.push(cur);
        cur = [];
      } else cur.push(tk);
    }
    if (cur.length) parts.push(cur);
    return parts;
  }
}

function numArgs(c: Cursor): number[] {
  if (!c.isSym("(")) return [];
  c.next();
  const nums: number[] = [];
  while (!c.done() && !c.isSym(")")) {
    const tk = c.next()!;
    if (tk.t === "num") nums.push(Number(tk.v));
  }
  c.acceptSym(")");
  return nums;
}

interface TypeResult {
  type: ColumnTypeInput;
  autoincrement?: boolean;
  /** Inline MySQL enum values; the caller creates a named enum. */
  inlineEnum?: string[];
}

function parseType(c: Cursor, enumNames: Set<string>, warn: (m: string) => void): TypeResult {
  const raw = c.qualifiedName();
  const base = raw.toLowerCase();
  if (base === "double") c.accept("precision");
  if ((base === "character" || base === "char") && c.accept("varying"))
    return { type: { kind: "string", length: numArgs(c)[0] ?? 255 } };
  if (base === "enum" && c.isSym("(")) {
    c.next();
    const values: string[] = [];
    while (!c.done() && !c.isSym(")")) {
      const tk = c.next()!;
      if (tk.t === "str") values.push(tk.v);
    }
    c.acceptSym(")");
    return { type: { kind: "text" }, inlineEnum: values };
  }
  const args = numArgs(c);
  let withTz = false;
  if (c.accept("with", "time", "zone")) withTz = true;
  else c.accept("without", "time", "zone");
  if (c.isSym("[")) {
    c.next();
    c.acceptSym("]");
    warn(`array type ${raw}[] imported as json.`);
    return { type: { kind: "json" } };
  }
  c.accept("unsigned");
  c.accept("signed");
  c.accept("zerofill");

  switch (base) {
    case "uuid":
      return { type: { kind: "uuid" } };
    case "varchar":
    case "nvarchar":
    case "varchar2":
      return { type: { kind: "string", length: args[0] ?? 255 } };
    case "char":
    case "character":
    case "nchar":
    case "bpchar":
      return args[0] === 36 ? { type: { kind: "uuid" } } : { type: { kind: "string", length: args[0] ?? 1 } };
    case "text":
    case "tinytext":
    case "mediumtext":
    case "longtext":
    case "citext":
    case "clob":
      return { type: { kind: "text" } };
    case "tinyint":
      return args[0] === 1 ? { type: { kind: "boolean" } } : { type: { kind: "smallint" } };
    case "smallint":
    case "int2":
      return { type: { kind: "smallint" } };
    case "int":
    case "integer":
    case "int4":
    case "mediumint":
      return { type: { kind: "int" } };
    case "bigint":
    case "int8":
      return { type: { kind: "bigint" } };
    case "smallserial":
    case "serial2":
      return { type: { kind: "smallint" }, autoincrement: true };
    case "serial":
    case "serial4":
      return { type: { kind: "int" }, autoincrement: true };
    case "bigserial":
    case "serial8":
      return { type: { kind: "bigint" }, autoincrement: true };
    case "decimal":
    case "numeric":
    case "dec":
    case "money":
      return { type: { kind: "decimal", precision: args[0] ?? 12, scale: args[1] ?? (base === "money" ? 2 : 0) } };
    case "real":
    case "float4":
      return { type: { kind: "float" } };
    case "float":
      return { type: { kind: args[0] !== undefined && args[0] > 24 ? "double" : "float" } };
    case "double":
    case "float8":
      return { type: { kind: "double" } };
    case "boolean":
    case "bool":
    case "bit":
      return { type: { kind: "boolean" } };
    case "date":
      return { type: { kind: "date" } };
    case "time":
    case "timetz":
      return { type: { kind: "time" } };
    case "timestamp":
    case "datetime":
      return { type: { kind: "timestamp", withTimezone: withTz } };
    case "timestamptz":
      return { type: { kind: "timestamp", withTimezone: true } };
    case "json":
    case "jsonb":
      return { type: { kind: "json" } };
    case "bytea":
    case "blob":
    case "tinyblob":
    case "mediumblob":
    case "longblob":
    case "binary":
    case "varbinary":
      return { type: { kind: "binary" } };
  }
  if (enumNames.has(raw)) return { type: { kind: "enum", enum: raw } };
  warn(`unknown type ${raw}; imported as text.`);
  return { type: { kind: "text" } };
}

/** Reads a DEFAULT expression; "skip" when it isn't portable. */
function parseDefault(c: Cursor, warn: (m: string) => void, where: string): DefaultValue | "skip" {
  const parenthesised = c.acceptSym("(");
  const tk = c.next();
  let result: DefaultValue | "skip" = "skip";
  if (tk) {
    const word = tk.v.toLowerCase();
    if (tk.t === "str") result = { kind: "literal", value: tk.v };
    else if (tk.t === "num") result = { kind: "literal", value: Number(tk.v) };
    else if (tk.t === "id" && (word === "true" || word === "false")) result = { kind: "literal", value: word === "true" };
    else if (tk.t === "id" && word === "null") result = "skip";
    else if (tk.t === "id" && ["now", "current_timestamp", "localtimestamp", "current_date", "getdate", "sysdate"].includes(word))
      result = { kind: "now" };
    else if (tk.t === "id" && ["gen_random_uuid", "uuid_generate_v4", "uuid", "newid"].includes(word))
      result = { kind: "uuid" };
    else if (tk.t === "id" && word === "nextval") result = { kind: "autoincrement" };
    else warn(`${where}: default is not portable and was dropped.`);
    if (tk.t === "id") c.skipGroup(); // now(), uuid()
  }
  while (c.acceptSym("::")) {
    c.qualifiedName();
    c.accept("varying");
    c.skipGroup();
  }
  if (parenthesised) c.acceptSym(")");
  return result;
}

const ACTIONS: Record<string, ReferentialAction> = {
  cascade: "cascade",
  restrict: "restrict",
  "set null": "setNull",
  "set default": "setDefault",
  "no action": "noAction",
};

function parseActions(c: Cursor): { onDelete?: ReferentialAction; onUpdate?: ReferentialAction } {
  const out: { onDelete?: ReferentialAction; onUpdate?: ReferentialAction } = {};
  while (c.is("on")) {
    c.next();
    const which = c.next()?.v.toLowerCase();
    let action = (c.next()?.v ?? "").toLowerCase();
    if (action === "set" || action === "no") action += ` ${(c.next()?.v ?? "").toLowerCase()}`;
    const a = ACTIONS[action];
    if (a && which === "delete") out.onDelete = a;
    if (a && which === "update") out.onUpdate = a;
  }
  return out;
}

type RelationOp = OpOf<"addRelation">;

function relation(
  table: string,
  from: string[],
  c: Cursor,
  name?: string,
): RelationOp {
  const to = c.qualifiedName();
  const columns = c.isSym("(") ? c.nameList() : undefined;
  const { onDelete, onUpdate } = parseActions(c);
  return {
    op: "addRelation",
    ...(name ? { name } : {}),
    from: { table, columns: from },
    to: { table: to, ...(columns ? { columns } : {}) },
    ...(onDelete ? { onDelete } : {}),
    ...(onUpdate ? { onUpdate } : {}),
  };
}

interface Sink {
  enums: OpOf<"addEnum">[];
  tables: OpOf<"addTable">[];
  indexes: OpOf<"addIndex">[];
  relations: RelationOp[];
  later: Op[];
  enumNames: Set<string>;
  warn: (m: string) => void;
}

export const MAX_IMPORT_BYTES = 512 * 1024;

export function parseSql(sql: string, dialectHint?: Dialect): ParsedImport {
  const warnings: string[] = [];
  const sink: Sink = {
    enums: [],
    tables: [],
    indexes: [],
    relations: [],
    later: [],
    enumNames: new Set(),
    warn: (m) => warnings.push(m),
  };
  const looksMysql = /`|\bENGINE\s*=|\bAUTO_INCREMENT\b/i.test(sql);
  const dialect: Dialect = dialectHint ?? (looksMysql ? "mysql" : "postgres");
  const statements = splitStatements(tokenize(sql));
  const skipped = new Map<string, number>();

  // Enum types first so columns can refer to them wherever they're declared.
  for (const st of statements) {
    const c = new Cursor(st);
    if (!c.accept("create", "type")) continue;
    try {
      const name = c.qualifiedName();
      if (!c.accept("as", "enum")) continue;
      c.expectSym("(");
      const values: string[] = [];
      while (!c.done() && !c.isSym(")")) {
        const tk = c.next()!;
        if (tk.t === "str") values.push(tk.v);
      }
      sink.enumNames.add(name);
      sink.enums.push({ op: "addEnum", name, values });
    } catch (e) {
      sink.warn(`Skipped a CREATE TYPE statement: ${(e as Error).message}.`);
    }
  }

  for (const st of statements) {
    const c = new Cursor(st);
    const head = st
      .slice(0, 2)
      .map((t) => t.v.toUpperCase())
      .join(" ");
    try {
      if (c.accept("create", "type")) continue;
      if (parseCreateTable(c, sink) || parseCreateIndex(c, sink) || parseAlterTable(c, sink) || parseComment(c, sink))
        continue;
      skipped.set(head, (skipped.get(head) ?? 0) + 1);
    } catch (e) {
      sink.warn(`Skipped "${head} …": ${(e as Error).message}.`);
    }
  }

  for (const [kind, count] of skipped)
    sink.warn(`Ignored ${count} ${kind || "unknown"} statement${count === 1 ? "" : "s"} (only schema definitions are imported).`);

  return {
    dialect,
    ops: [...sink.enums, ...sink.tables, ...sink.later, ...sink.indexes, ...sink.relations],
    warnings,
  };
}

function parseCreateIndex(c: Cursor, sink: Sink): boolean {
  const start = c.i;
  if (!c.accept("create")) return false;
  const unique = c.accept("unique");
  if (!c.accept("index")) {
    c.i = start;
    return false;
  }
  c.accept("concurrently");
  c.accept("if", "not", "exists");
  const name = c.is("on") ? undefined : c.qualifiedName();
  if (!c.accept("on")) throw new Error("expected ON");
  c.accept("only");
  const table = c.qualifiedName();
  if (c.accept("using")) c.next();
  const columns = c.nameList();
  if (c.is("where")) sink.warn(`Index ${name ?? `on ${table}`}: partial index condition dropped.`);
  sink.indexes.push({ op: "addIndex", table, columns, ...(unique ? { unique } : {}), ...(name ? { name } : {}) });
  return true;
}

function parseAlterTable(c: Cursor, sink: Sink): boolean {
  if (!c.accept("alter", "table")) return false;
  c.accept("only");
  c.accept("if", "exists");
  const table = c.qualifiedName();
  let handled = false;
  while (c.accept("add")) {
    const name = c.accept("constraint") ? c.ident() : undefined;
    if (c.accept("foreign", "key")) {
      const from = c.nameList();
      if (!c.accept("references")) throw new Error("expected REFERENCES");
      sink.relations.push(relation(table, from, c, name));
    } else if (c.accept("unique")) {
      c.accept("key");
      c.accept("index");
      const idx = c.isName() ? c.ident() : name;
      sink.indexes.push({ op: "addIndex", table, columns: c.nameList(), unique: true, ...(idx ? { name: idx } : {}) });
    } else if (c.accept("primary", "key")) {
      for (const column of c.nameList())
        sink.later.push({ op: "changeColumn", table, column, set: { primaryKey: true, nullable: false } });
    } else if (c.accept("index") || c.accept("key")) {
      const idx = c.isName() ? c.ident() : undefined;
      sink.indexes.push({ op: "addIndex", table, columns: c.nameList(), ...(idx ? { name: idx } : {}) });
    } else break;
    handled = true;
    while (!c.done() && !c.isSym(",")) c.next();
    c.acceptSym(",");
  }
  if (!handled) sink.warn(`Ignored ALTER TABLE ${table}: only ADD CONSTRAINT / INDEX is imported.`);
  return true;
}

function parseComment(c: Cursor, sink: Sink): boolean {
  if (c.accept("comment", "on", "table")) return true; // table comments have no op yet
  if (!c.accept("comment", "on", "column")) return false;
  const parts: string[] = [c.ident()];
  while (c.acceptSym(".")) parts.push(c.ident());
  c.accept("is");
  const value = c.next();
  if (parts.length >= 2 && value?.t === "str" && value.v)
    sink.later.push({ op: "changeColumn", table: parts.at(-2)!, column: parts.at(-1)!, set: { comment: value.v.slice(0, 1000) } });
  return true;
}

function parseCreateTable(c: Cursor, sink: Sink): boolean {
  const start = c.i;
  if (!c.accept("create")) return false;
  if (!c.accept("temporary") && !c.accept("temp")) c.accept("unlogged");
  if (!c.accept("table")) {
    c.i = start;
    return false;
  }
  c.accept("if", "not", "exists");
  const table = c.qualifiedName();
  if (!c.isSym("(")) {
    sink.warn(`Skipped CREATE TABLE ${table}: only column definitions are supported (not AS SELECT / LIKE).`);
    return true;
  }

  const columns: ColumnSpec[] = [];
  let primaryKey: string[] = [];

  for (const part of c.parts()) {
    const p = new Cursor(part);
    const constraintName = p.accept("constraint") ? p.ident() : undefined;

    if (p.accept("primary", "key")) {
      primaryKey = p.nameList();
      continue;
    }
    if (p.is("unique") && (p.isSym("(", 1) || p.is("key", 1) || p.is("index", 1) || (p.isName(1) && p.isSym("(", 2)))) {
      p.next();
      p.accept("key");
      p.accept("index");
      const name = p.isName() ? p.ident() : constraintName;
      sink.indexes.push({ op: "addIndex", table, columns: p.nameList(), unique: true, ...(name ? { name } : {}) });
      continue;
    }
    if (p.accept("foreign", "key")) {
      const from = p.nameList();
      if (!p.accept("references")) throw new Error("expected REFERENCES");
      sink.relations.push(relation(table, from, p, constraintName));
      continue;
    }
    if ((p.is("key") || p.is("index") || p.is("fulltext") || p.is("spatial")) && (p.isSym("(", 1) || p.isSym("(", 2) || p.is("key", 1) || p.is("index", 1))) {
      const kind = p.next()!.v.toLowerCase();
      p.accept("key");
      p.accept("index");
      const name = p.isName() ? p.ident() : undefined;
      if (kind === "fulltext" || kind === "spatial")
        sink.warn(`${table}: ${kind.toUpperCase()} index imported as a plain index.`);
      sink.indexes.push({ op: "addIndex", table, columns: p.nameList(), ...(name ? { name } : {}) });
      continue;
    }
    if (p.is("check") || p.is("exclude")) {
      sink.warn(`${table}: ${p.peek()!.v.toUpperCase()} constraint dropped (not modelled).`);
      continue;
    }

    // Column definition.
    const name = p.ident();
    const where = `${table}.${name}`;
    const parsed = parseType(p, sink.enumNames, (m) => sink.warn(`${where}: ${m}`));
    let type = parsed.type;
    if (parsed.inlineEnum) {
      const enumName = `${table}_${name}`;
      sink.enums.push({ op: "addEnum", name: enumName, values: parsed.inlineEnum });
      sink.enumNames.add(enumName);
      type = { kind: "enum", enum: enumName };
    }
    const col: ColumnSpec = { name, type, nullable: true };
    if (parsed.autoincrement) col.default = { kind: "autoincrement" };

    while (!p.done()) {
      if (p.accept("not", "null")) col.nullable = false;
      else if (p.accept("null")) col.nullable = true;
      else if (p.accept("primary", "key")) primaryKey = [name];
      else if (p.accept("unique")) {
        p.accept("key");
        col.unique = true;
      } else if (p.accept("default")) {
        const d = parseDefault(p, sink.warn, where);
        if (d !== "skip") col.default = d;
      } else if (p.accept("auto_increment") || p.accept("autoincrement")) col.default = { kind: "autoincrement" };
      else if (p.accept("generated")) {
        while (!p.done() && !p.is("identity") && !p.is("as")) p.next();
        p.accept("as");
        if (p.accept("identity")) {
          col.default = { kind: "autoincrement" };
          p.skipGroup();
        } else {
          p.skipGroup();
          sink.warn(`${where}: generated expression dropped.`);
        }
      } else if (p.accept("references")) sink.relations.push(relation(table, [name], p));
      else if (p.accept("comment")) {
        const tk = p.next();
        if (tk?.t === "str" && tk.v) col.comment = tk.v.slice(0, 1000);
      } else if (p.accept("check")) {
        p.skipGroup();
        sink.warn(`${where}: CHECK constraint dropped.`);
      } else if (p.accept("collate") || p.accept("charset")) p.next();
      else if (p.accept("character", "set")) p.next();
      else if (p.accept("on", "update")) {
        p.next();
        p.skipGroup();
      } else if (p.accept("constraint")) p.ident();
      else p.next();
    }
    columns.push(col);
  }

  if (columns.length === 0) {
    sink.warn(`Skipped table ${table}: no columns.`);
    return true;
  }
  for (const k of primaryKey) {
    const col = columns.find((x) => x.name === k);
    if (col) col.nullable = false;
  }
  sink.tables.push({ op: "addTable", name: table, columns, ...(primaryKey.length ? { primaryKey } : {}) });
  return true;
}
