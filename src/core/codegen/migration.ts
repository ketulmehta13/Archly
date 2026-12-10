import { analyzeMigration, findingsToSqlComments } from "../safety";
import type { SafetyFinding, SafetyOptions } from "../safety";
import { deepEqual } from "../util";
import type { Column, Dialect, EnumDef, Id, Index, Relation, Schema, Table } from "../schema/types";
import {
  addForeignKey,
  columnDefinition,
  createEnum,
  createIndex,
  createTable,
  quoteIdent,
  quoteString,
  sqlDefault,
  sqlType,
} from "./sql";

/**
 * Migration SQL between two schemas. Matching is by stable id, so renames
 * become RENAME statements instead of DROP + ADD (no data loss).
 *
 * Statement order is chosen so the script runs top to bottom:
 *   1. drop foreign keys and indexes that go away or change
 *   2. drop tables
 *   3. enum changes (Postgres)
 *   4. rename tables
 *   5. primary-key drops, then column renames / drops / adds / alters
 *   6. primary-key adds
 *   7. create tables, indexes, foreign keys
 *   8. drop enums
 */

export interface Migration {
  dialect: Dialect;
  statements: string[];
  /** Destructive or risky steps, for display next to the SQL. */
  warnings: string[];
  /** Structured safety findings (core/safety), also written at the top of `sql`. */
  findings: SafetyFinding[];
  sql: string;
}

const byId = <T extends { id: Id }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));

export function generateMigration(before: Schema, after: Schema, safety: SafetyOptions = {}): Migration {
  const dialect = after.dialect;
  const pg = dialect === "postgres";
  const q = (name: string) => quoteIdent(dialect, name);
  const out: string[] = [];
  const warnings: string[] = [];
  /** Notes about the generated script itself (not covered by the safety check). */
  const notes: string[] = [];

  if (before.dialect !== after.dialect) {
    const note = `Dialect changed from ${before.dialect} to ${after.dialect}; the migration is written for ${after.dialect}.`;
    warnings.push(note);
    notes.push(note);
  }

  const bT = byId(before.tables);
  const aT = byId(after.tables);
  const bR = byId(before.relations);
  const aR = byId(after.relations);
  const bE = byId(before.enums);
  const aE = byId(after.enums);
  const kept = after.tables.filter((t) => bT.has(t.id));
  const col = (t: Table, id: Id) => t.columns.find((c) => c.id === id);

  // MySQL enums live inline in the column type, so an enum change is a type change.
  const enumChanged = (enumId: Id) => {
    const a = bE.get(enumId);
    const b = aE.get(enumId);
    return !a || !b || !deepEqual(a.values, b.values);
  };
  const typeChanged = (a: Column, b: Column) =>
    !deepEqual(a.type, b.type) || (!pg && b.type.kind === "enum" && enumChanged(b.type.enumId));

  // Columns whose type changes force any FK through them to be recreated.
  const retyped = new Set<Id>();
  for (const t of kept)
    for (const c of t.columns) {
      const prev = col(bT.get(t.id)!, c.id);
      if (prev && typeChanged(prev, c)) retyped.add(c.id);
    }
  const touchesRetyped = (r: Relation) =>
    [...r.from.columnIds, ...r.to.columnIds].some((id) => retyped.has(id));

  // 1. Drop foreign keys.
  const recreate = new Set<Id>();
  for (const r of before.relations) {
    const next = aR.get(r.id);
    const sameExceptName = next && deepEqual({ ...r, name: "" }, { ...next, name: "" });
    const changed = !next || !sameExceptName || touchesRetyped(next);
    if (!changed && next.name === r.name) continue;
    const child = bT.get(r.from.tableId)!;
    out.push(`ALTER TABLE ${q(child.name)} DROP ${pg ? "CONSTRAINT" : "FOREIGN KEY"} ${q(r.name)};`);
    if (next) recreate.add(r.id);
  }

  // 1b. Drop or rename indexes on kept tables.
  const newIndexes: { table: Table; index: Index }[] = [];
  for (const t of kept) {
    const prev = bT.get(t.id)!;
    const nextIdx = byId(t.indexes);
    for (const i of prev.indexes) {
      const n = nextIdx.get(i.id);
      const colsChanged = n && (n.unique !== i.unique || !deepEqual(n.columns, i.columns) || n.columns.some((c) => retyped.has(c) && !pg));
      if (n && !colsChanged) {
        if (n.name !== i.name)
          out.push(pg ? `ALTER INDEX ${q(i.name)} RENAME TO ${q(n.name)};` : `ALTER TABLE ${q(prev.name)} RENAME INDEX ${q(i.name)} TO ${q(n.name)};`);
        continue;
      }
      out.push(pg ? `DROP INDEX ${q(i.name)};` : `DROP INDEX ${q(i.name)} ON ${q(prev.name)};`);
      if (n) newIndexes.push({ table: t, index: n });
    }
    for (const n of t.indexes) if (!prev.indexes.some((i) => i.id === n.id)) newIndexes.push({ table: t, index: n });
  }

  // 2. Drop tables.
  for (const t of before.tables) {
    if (aT.has(t.id)) continue;
    out.push(`DROP TABLE ${q(t.name)};`);
    warnings.push(`Drops table ${t.name} and all of its rows.`);
  }

  // 3. Enums (Postgres types).
  const droppedEnums: EnumDef[] = [];
  if (pg) {
    for (const e of after.enums) {
      const prev = bE.get(e.id);
      if (!prev) {
        out.push(createEnum(e));
        continue;
      }
      if (prev.name !== e.name) out.push(`ALTER TYPE ${q(prev.name)} RENAME TO ${q(e.name)};`);
      for (const v of e.values)
        if (!prev.values.includes(v)) out.push(`ALTER TYPE ${q(e.name)} ADD VALUE ${quoteString(v)};`);
      const removed = prev.values.filter((v) => !e.values.includes(v));
      if (removed.length) {
        out.push(`-- TODO: PostgreSQL cannot drop enum values (${removed.join(", ")}) from ${e.name}; recreate the type by hand.`);
        warnings.push(`Enum ${e.name}: removing values (${removed.join(", ")}) needs a manual type rebuild in PostgreSQL.`);
      }
    }
    for (const e of before.enums) if (!aE.has(e.id)) droppedEnums.push(e);
  }

  // 4. Rename tables.
  for (const t of kept) {
    const prev = bT.get(t.id)!;
    if (prev.name !== t.name)
      out.push(pg ? `ALTER TABLE ${q(prev.name)} RENAME TO ${q(t.name)};` : `RENAME TABLE ${q(prev.name)} TO ${q(t.name)};`);
  }

  // 5. Columns.
  const pkAdds: string[] = [];
  for (const t of kept) {
    const prev = bT.get(t.id)!;
    const tn = q(t.name);
    const pkChanged = !deepEqual(prev.primaryKey, t.primaryKey);
    if (pkChanged && prev.primaryKey.length) {
      out.push(pg ? `ALTER TABLE ${tn} DROP CONSTRAINT ${q(`${prev.name}_pkey`)};` : `ALTER TABLE ${tn} DROP PRIMARY KEY;`);
      if (pg) {
        const note = `${t.name}: assumes the primary key constraint is named ${prev.name}_pkey (the PostgreSQL default).`;
        warnings.push(note);
        notes.push(note);
      }
    }
    if (pkChanged && t.primaryKey.length)
      pkAdds.push(`ALTER TABLE ${tn} ADD PRIMARY KEY (${t.primaryKey.map((id) => q(col(t, id)!.name)).join(", ")});`);

    const singlePk = (tbl: Table, c: Column) => tbl.primaryKey.length === 1 && tbl.primaryKey[0] === c.id;

    for (const c of prev.columns) {
      if (t.columns.some((x) => x.id === c.id)) continue;
      out.push(`ALTER TABLE ${tn} DROP COLUMN ${q(c.name)};`);
      warnings.push(`Drops column ${t.name}.${c.name} and its data.`);
    }

    for (const c of t.columns) {
      const p = col(prev, c.id);
      if (!p) {
        out.push(`ALTER TABLE ${tn} ADD COLUMN ${columnDefinition(dialect, t, c, after.enums)};`);
        if (!c.nullable && !c.default)
          warnings.push(`Adds NOT NULL column ${t.name}.${c.name} without a default: fails if the table has rows.`);
        continue;
      }
      if (p.name !== c.name) out.push(`ALTER TABLE ${tn} RENAME COLUMN ${q(p.name)} TO ${q(c.name)};`);
      const cn = q(c.name);
      const tChanged = typeChanged(p, c);
      const nChanged = p.nullable !== c.nullable;
      const dChanged = !deepEqual(p.default, c.default);
      const comChanged = (p.comment ?? "") !== (c.comment ?? "");
      const uq = (tbl: Table, x: Column) => x.unique && !singlePk(tbl, x);
      const uChanged = uq(prev, p) !== uq(t, c);

      if (tChanged) warnings.push(`Changes the type of ${t.name}.${c.name}: may fail or lose precision on existing data.`);
      if (nChanged && !c.nullable) warnings.push(`Makes ${t.name}.${c.name} NOT NULL: fails if any row holds NULL.`);

      if (pg) {
        if (tChanged) {
          const type = sqlType(dialect, c.type, after.enums);
          out.push(`ALTER TABLE ${tn} ALTER COLUMN ${cn} TYPE ${type} USING ${cn}::${type};`);
        }
        if (nChanged) out.push(`ALTER TABLE ${tn} ALTER COLUMN ${cn} ${c.nullable ? "DROP" : "SET"} NOT NULL;`);
        if (dChanged) {
          if (p.default?.kind === "autoincrement") out.push(`ALTER TABLE ${tn} ALTER COLUMN ${cn} DROP IDENTITY IF EXISTS;`);
          if (c.default?.kind === "autoincrement") out.push(`ALTER TABLE ${tn} ALTER COLUMN ${cn} ADD GENERATED BY DEFAULT AS IDENTITY;`);
          else {
            const d = c.default ? sqlDefault(dialect, c.default) : null;
            out.push(`ALTER TABLE ${tn} ALTER COLUMN ${cn} ${d === null ? "DROP DEFAULT" : `SET DEFAULT ${d}`};`);
          }
        }
        if (comChanged)
          out.push(`COMMENT ON COLUMN ${tn}.${cn} IS ${c.comment ? quoteString(c.comment) : "NULL"};`);
        if (uChanged) {
          const key = q(`${t.name}_${c.name}_key`);
          out.push(uq(t, c) ? `ALTER TABLE ${tn} ADD CONSTRAINT ${key} UNIQUE (${cn});` : `ALTER TABLE ${tn} DROP CONSTRAINT ${q(`${prev.name}_${p.name}_key`)};`);
        }
      } else {
        if (tChanged || nChanged || dChanged || comChanged)
          out.push(`ALTER TABLE ${tn} MODIFY COLUMN ${columnDefinition(dialect, t, { ...c, unique: false }, after.enums)};`);
        if (uChanged) out.push(uq(t, c) ? `ALTER TABLE ${tn} ADD UNIQUE INDEX ${cn} (${cn});` : `ALTER TABLE ${tn} DROP INDEX ${q(p.name)};`);
      }
    }

    if ((prev.comment ?? "") !== (t.comment ?? ""))
      out.push(
        pg
          ? `COMMENT ON TABLE ${tn} IS ${t.comment ? quoteString(t.comment) : "NULL"};`
          : `ALTER TABLE ${tn} COMMENT = ${quoteString(t.comment ?? "")};`,
      );
  }

  // 6. Primary keys.
  out.push(...pkAdds);

  // 7. New tables, indexes, foreign keys.
  for (const t of after.tables) {
    if (bT.has(t.id)) continue;
    out.push(createTable(dialect, t, after.enums));
    for (const i of t.indexes) newIndexes.push({ table: t, index: i });
  }
  for (const { table, index } of newIndexes) out.push(createIndex(dialect, table, index));
  for (const r of after.relations)
    if (!bR.has(r.id) || recreate.has(r.id)) out.push(addForeignKey(dialect, after, r));

  // 8. Drop enums no column uses any more.
  for (const e of droppedEnums) out.push(`DROP TYPE ${q(e.name)};`);

  const findings = out.length ? analyzeMigration(before, after, safety) : [];
  return { dialect, statements: out, warnings, findings, sql: render(dialect, out, findings, notes) };
}

function render(dialect: Dialect, statements: string[], findings: SafetyFinding[], extraNotes: string[]): string {
  const header = `-- Migration generated by DraftDB · ${dialect === "postgres" ? "PostgreSQL" : "MySQL"}`;
  if (statements.length === 0) return `${header}\n-- No changes.\n`;
  const notes = [...findingsToSqlComments(findings), ...extraNotes.map((w) => `-- NOTE: ${w}`)];
  const body =
    dialect === "postgres"
      ? ["BEGIN;", "", ...statements, "", "COMMIT;"]
      : ["-- MySQL commits each DDL statement implicitly; this script is not atomic.", "", ...statements];
  return `${[header, ...notes].join("\n")}\n\n${body.join("\n")}\n`;
}
