import { relationCardinality } from "../schema/cardinality";
import { singularize } from "../schema/naming";
import type { Column, DefaultValue, EnumDef, ReferentialAction, Schema, Table } from "../schema/types";

/**
 * Schema → Prisma schema file. Models are PascalCase singular names mapped to
 * the real table (`@@map`); fields keep their column names so the generated
 * client matches the database 1:1. Every relation is named after its FK
 * constraint, which keeps self-relations and parallel relations unambiguous.
 */

const IDENT = /^[A-Za-z][A-Za-z0-9_]*$/;

export function modelName(table: string, singular = true): string {
  const pascal = (singular ? singularize(table) : table)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join("");
  return /^[A-Za-z]/.test(pascal) ? pascal : `M${pascal}`;
}

const ACTION: Record<ReferentialAction, string> = {
  cascade: "Cascade",
  restrict: "Restrict",
  setNull: "SetNull",
  setDefault: "SetDefault",
  noAction: "NoAction",
};

const str = (s: string) => JSON.stringify(s);

function enumValueIdent(v: string): string {
  const cleaned = v.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z]/.test(cleaned) ? cleaned : `v_${cleaned}`;
}

function fieldType(schema: Schema, c: Column): { type: string; native: string | null } {
  const pg = schema.dialect === "postgres";
  const t = c.type;
  switch (t.kind) {
    case "uuid":
      return { type: "String", native: pg ? "@db.Uuid" : "@db.Char(36)" };
    case "string":
      return { type: "String", native: `@db.VarChar(${t.length})` };
    case "text":
      return { type: "String", native: pg ? null : "@db.Text" };
    case "smallint":
      return { type: "Int", native: "@db.SmallInt" };
    case "int":
      return { type: "Int", native: null };
    case "bigint":
      return { type: "BigInt", native: null };
    case "decimal":
      return { type: "Decimal", native: `@db.Decimal(${t.precision}, ${t.scale})` };
    case "float":
      return { type: "Float", native: pg ? "@db.Real" : "@db.Float" };
    case "double":
      return { type: "Float", native: null };
    case "boolean":
      return { type: "Boolean", native: null };
    case "date":
      return { type: "DateTime", native: "@db.Date" };
    case "time":
      return { type: "DateTime", native: "@db.Time" };
    case "timestamp":
      return { type: "DateTime", native: pg ? (t.withTimezone ? "@db.Timestamptz" : "@db.Timestamp") : null };
    case "json":
      return { type: "Json", native: null };
    case "binary":
      return { type: "Bytes", native: null };
    case "enum": {
      const e = schema.enums.find((x) => x.id === t.enumId);
      return { type: e ? modelName(e.name, false) : "String", native: null };
    }
  }
}

function defaultAttr(c: Column, d: DefaultValue): string | null {
  switch (d.kind) {
    case "now":
      return "@default(now())";
    case "uuid":
      return "@default(uuid())";
    case "autoincrement":
      return "@default(autoincrement())";
    case "literal": {
      const v = d.value;
      if (v === null) return null;
      if (c.type.kind === "enum" && typeof v === "string") return `@default(${enumValueIdent(v)})`;
      if (c.type.kind === "json") return `@default(${str(JSON.stringify(v))})`;
      if (typeof v === "string") return `@default(${str(v)})`;
      return `@default(${String(v)})`;
    }
  }
}

function renderEnum(e: EnumDef): string {
  const lines = e.values.map((v) => {
    const id = enumValueIdent(v);
    return id === v ? `  ${id}` : `  ${id} @map(${str(v)})`;
  });
  const name = modelName(e.name, false);
  if (name !== e.name) lines.push("", `  @@map(${str(e.name)})`);
  return `enum ${name} {\n${lines.join("\n")}\n}`;
}

interface Field {
  name: string;
  type: string;
  attrs: string[];
  doc?: string;
}

function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}${i}`;
  taken.add(name);
  return name;
}

function lowerFirst(s: string) {
  return s[0]!.toLowerCase() + s.slice(1);
}

export function generatePrisma(schema: Schema): string {
  const models = new Map(schema.tables.map((t) => [t.id, modelName(t.name)]));
  const fields = new Map<string, Field[]>();
  const taken = new Map<string, Set<string>>();

  for (const t of schema.tables) {
    const names = new Set(t.columns.map((c) => c.name));
    taken.set(t.id, names);
    const singlePk = t.primaryKey.length === 1 ? t.primaryKey[0] : null;
    fields.set(
      t.id,
      t.columns.map((c) => {
        const { type, native } = fieldType(schema, c);
        const attrs: string[] = [];
        if (c.id === singlePk) attrs.push("@id");
        if (c.unique && c.id !== singlePk) attrs.push("@unique");
        const def = c.default ? defaultAttr(c, c.default) : null;
        if (def) attrs.push(def);
        if (!IDENT.test(c.name)) attrs.push(`@map(${str(c.name)})`);
        if (native) attrs.push(native);
        return {
          name: IDENT.test(c.name) ? c.name : c.name.replace(/[^A-Za-z0-9_]/g, "_"),
          type: `${type}${c.nullable ? "?" : ""}`,
          attrs,
          doc: c.comment,
        };
      }),
    );
  }

  for (const r of schema.relations) {
    const child = schema.tables.find((t) => t.id === r.from.tableId);
    const parent = schema.tables.find((t) => t.id === r.to.tableId);
    if (!child || !parent) continue;
    const fkCols = r.from.columnIds.map((id) => child.columns.find((c) => c.id === id)!);
    const refCols = r.to.columnIds.map((id) => parent.columns.find((c) => c.id === id)!);
    const optional = fkCols.some((c) => c.nullable);
    const oneToOne = relationCardinality(schema, r) === "1-1";

    const base =
      fkCols.length === 1 && /_id$/i.test(fkCols[0]!.name) && fkCols[0]!.name.length > 3
        ? fkCols[0]!.name.replace(/_id$/i, "")
        : lowerFirst(models.get(parent.id)!);
    const childField = uniqueName(base, taken.get(child.id)!);
    const args = [
      str(r.name),
      `fields: [${fkCols.map((c) => c.name).join(", ")}]`,
      `references: [${refCols.map((c) => c.name).join(", ")}]`,
    ];
    if (r.onDelete !== "noAction") args.push(`onDelete: ${ACTION[r.onDelete]}`);
    if (r.onUpdate !== "noAction") args.push(`onUpdate: ${ACTION[r.onUpdate]}`);
    args.push(`map: ${str(r.name)}`);
    fields.get(child.id)!.push({
      name: childField,
      type: `${models.get(parent.id)}${optional ? "?" : ""}`,
      attrs: [`@relation(${args.join(", ")})`],
    });

    const backBase = oneToOne ? lowerFirst(models.get(child.id)!) : child.name;
    const backField = uniqueName(child.id === parent.id ? `${backBase}_children` : backBase, taken.get(parent.id)!);
    fields.get(parent.id)!.push({
      name: backField,
      type: `${models.get(child.id)}${oneToOne ? "?" : "[]"}`,
      attrs: [`@relation(${str(r.name)})`],
    });
  }

  const blocks: string[] = [
    "// Generated by DraftDB",
    `generator client {\n  provider = "prisma-client-js"\n}`,
    `datasource db {\n  provider = "${schema.dialect === "postgres" ? "postgresql" : "mysql"}"\n  url      = env("DATABASE_URL")\n}`,
  ];

  for (const t of schema.tables) blocks.push(renderModel(t, models.get(t.id)!, fields.get(t.id)!));
  for (const e of schema.enums) blocks.push(renderEnum(e));
  return `${blocks.join("\n\n")}\n`;
}

function renderModel(t: Table, name: string, fields: Field[]): string {
  const nameWidth = Math.max(...fields.map((f) => f.name.length));
  const typeWidth = Math.max(...fields.map((f) => f.type.length));
  const lines: string[] = [];
  for (const f of fields) {
    if (f.doc) lines.push(`  /// ${f.doc.replace(/\n/g, " ")}`);
    lines.push(`  ${f.name.padEnd(nameWidth)} ${f.type.padEnd(typeWidth)} ${f.attrs.join(" ")}`.trimEnd());
  }
  const colName = (id: string) => t.columns.find((c) => c.id === id)?.name ?? id;
  const extra: string[] = [];
  if (t.primaryKey.length > 1) extra.push(`  @@id([${t.primaryKey.map(colName).join(", ")}])`);
  for (const i of t.indexes)
    extra.push(`  @@${i.unique ? "unique" : "index"}([${i.columns.map(colName).join(", ")}], map: ${str(i.name)})`);
  if (name !== t.name) extra.push(`  @@map(${str(t.name)})`);
  const doc = t.comment ? `/// ${t.comment.replace(/\n/g, " ")}\n` : "";
  return `${doc}model ${name} {\n${lines.join("\n")}${extra.length ? `\n\n${extra.join("\n")}` : ""}\n}`;
}
