import type { ColumnType, Dialect, EnumDef, Id, Relation, Schema, Table } from "../schema/types";
import { deepEqual } from "../util";

/**
 * Migration safety check. Compares two schema versions the same way the
 * migration generator does (by stable id) and reports steps that can lose
 * data, fail on existing rows, or block writes while they run.
 *
 * Statements about locks and rewrites are limited to documented behaviour of
 * PostgreSQL 12+ and MySQL 8 (InnoDB). Where behaviour depends on server
 * settings or the data itself, the message says so instead of guessing.
 */

export type Severity = "danger" | "warning" | "info";

export type FindingCode =
  | "DROP_TABLE"
  | "DROP_COLUMN"
  | "POSSIBLE_RENAME_TABLE"
  | "POSSIBLE_RENAME_COLUMN"
  | "RENAME_TABLE"
  | "RENAME_COLUMN"
  | "ADD_NOT_NULL_WITHOUT_DEFAULT"
  | "ADD_COLUMN_VOLATILE_DEFAULT"
  | "SET_NOT_NULL"
  | "TYPE_NARROWING"
  | "TYPE_REWRITE"
  | "ENUM_CONVERSION"
  | "ENUM_VALUE_REMOVED"
  | "ENUM_VALUE_ADDED"
  | "ADD_FOREIGN_KEY"
  | "ADD_UNIQUE"
  | "INDEX_WITHOUT_CONCURRENTLY"
  | "REFERENCED_BY_OTHER_TABLES";

export interface SafetyFinding {
  code: FindingCode;
  severity: Severity;
  /** Table names (current name, or the old name for dropped tables). */
  tables: string[];
  /** `table.column` names. */
  columns: string[];
  message: string;
  whyItMatters: string;
  saferAlternative: string | null;
  /** Estimated rows in the affected table, when known. */
  rows?: number;
}

export interface SafetyOptions {
  /** Estimated rows per table, keyed by table name (case-insensitive). */
  rowCounts?: Record<string, number>;
  /** At or above this many rows, lock and rewrite findings become dangers. Default 1,000,000. */
  largeTableRows?: number;
}

export const DEFAULT_LARGE_TABLE_ROWS = 1_000_000;

/** Findings that depend on existing rows: on an empty table they are informational. */
const DATA_DEPENDENT = new Set<FindingCode>([
  "DROP_TABLE",
  "DROP_COLUMN",
  "POSSIBLE_RENAME_TABLE",
  "POSSIBLE_RENAME_COLUMN",
  "ADD_NOT_NULL_WITHOUT_DEFAULT",
  "SET_NOT_NULL",
  "TYPE_NARROWING",
  "ENUM_CONVERSION",
  "ENUM_VALUE_REMOVED",
  "ADD_FOREIGN_KEY",
  "ADD_UNIQUE",
]);

/** Findings whose cost grows with table size (locks held for a scan, rewrite or index build). */
const SIZE_DEPENDENT = new Set<FindingCode>([
  "ADD_COLUMN_VOLATILE_DEFAULT",
  "SET_NOT_NULL",
  "TYPE_REWRITE",
  "ADD_FOREIGN_KEY",
  "ADD_UNIQUE",
  "INDEX_WITHOUT_CONCURRENTLY",
]);

const SEVERITY_ORDER: Record<Severity, number> = { danger: 0, warning: 1, info: 2 };

const byId = <T extends { id: Id }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));
const INT_RANK: Partial<Record<ColumnType["kind"], number>> = { smallint: 1, int: 2, bigint: 3 };

type TypeChange =
  | { kind: "none" }
  | { kind: "metadata" }
  | { kind: "narrowing"; reason: string }
  | { kind: "enum"; reason: string; risky: boolean }
  | { kind: "rewrite"; reason: string };

function typeLabel(t: ColumnType, enums: EnumDef[]): string {
  switch (t.kind) {
    case "string":
      return `varchar(${t.length})`;
    case "decimal":
      return `decimal(${t.precision},${t.scale})`;
    case "timestamp":
      return t.withTimezone ? "timestamptz" : "timestamp";
    case "enum":
      return `enum ${enums.find((e) => e.id === t.enumId)?.name ?? "?"}`;
    default:
      return t.kind;
  }
}

/** How risky changing a column from `a` to `b` is, per dialect. */
export function classifyTypeChange(
  a: ColumnType,
  b: ColumnType,
  dialect: Dialect,
  enumValuesChanged: (id: Id) => boolean = () => false,
): TypeChange {
  const pg = dialect === "postgres";
  if (deepEqual(a, b)) {
    // MySQL enums are inline: changing the enum's values is a column type change.
    if (!pg && b.kind === "enum" && enumValuesChanged(b.enumId))
      return { kind: "enum", reason: "the enum's values change", risky: false };
    return { kind: "none" };
  }
  if (a.kind === "enum" || b.kind === "enum") {
    if (b.kind === "enum")
      return { kind: "enum", reason: "values outside the enum's list make it fail", risky: true };
    const toText = b.kind === "text" || b.kind === "string";
    return { kind: "enum", reason: "converts from an enum", risky: !toText };
  }
  if (a.kind === "string" && b.kind === "string") {
    if (b.length < a.length) return { kind: "narrowing", reason: `shortens varchar(${a.length}) to varchar(${b.length})` };
    return pg ? { kind: "metadata" } : { kind: "rewrite", reason: "lengthens a varchar" };
  }
  if (a.kind === "decimal" && b.kind === "decimal") {
    if (b.precision < a.precision || b.scale < a.scale)
      return { kind: "narrowing", reason: "reduces decimal precision or scale" };
    return pg && b.scale === a.scale ? { kind: "metadata" } : { kind: "rewrite", reason: "changes decimal precision" };
  }
  if (a.kind === "timestamp" && b.kind === "timestamp")
    return { kind: "rewrite", reason: "switches between timestamp and timestamptz" };
  if (a.kind === b.kind) return { kind: "none" };
  const ra = INT_RANK[a.kind];
  const rb = INT_RANK[b.kind];
  if (ra && rb)
    return rb > ra
      ? { kind: "rewrite", reason: `widens ${a.kind} to ${b.kind}` }
      : { kind: "narrowing", reason: `narrows ${a.kind} to ${b.kind}` };
  if (a.kind === "string" && b.kind === "text")
    return pg ? { kind: "metadata" } : { kind: "rewrite", reason: "converts varchar to text" };
  if (b.kind === "text") return { kind: "rewrite", reason: `converts ${a.kind} to text` };
  if (a.kind === "float" && b.kind === "double") return { kind: "rewrite", reason: "widens float to double" };
  if (a.kind === "date" && b.kind === "timestamp") return { kind: "rewrite", reason: "widens date to timestamp" };
  if (ra && b.kind === "decimal") return { kind: "rewrite", reason: `converts ${a.kind} to decimal` };
  return { kind: "narrowing", reason: `converts ${a.kind} to ${b.kind}, and values that don't convert fail or lose data` };
}

const sameTypeShape = (a: ColumnType, b: ColumnType) => a.kind === b.kind && (a.kind !== "enum" || deepEqual(a, b));

export function analyzeMigration(before: Schema, after: Schema, options: SafetyOptions = {}): SafetyFinding[] {
  const dialect = after.dialect;
  const pg = dialect === "postgres";
  const findings: SafetyFinding[] = [];
  const bT = byId(before.tables);
  const aT = byId(after.tables);
  const bE = byId(before.enums);
  const aE = byId(after.enums);
  const bR = byId(before.relations);
  const kept = after.tables.filter((t) => bT.has(t.id));
  const added = after.tables.filter((t) => !bT.has(t.id));
  const dropped = before.tables.filter((t) => !aT.has(t.id));
  const col = (t: Table, id: Id) => t.columns.find((c) => c.id === id);
  const colName = (t: Table, id: Id) => col(t, id)?.name ?? "?";
  const enumValuesChanged = (id: Id) => !deepEqual(bE.get(id)?.values, aE.get(id)?.values);
  const add = (f: Omit<SafetyFinding, "columns" | "saferAlternative"> & Partial<SafetyFinding>) =>
    findings.push({ columns: [], saferAlternative: null, ...f });

  /** Relations in `before` from another table that reference this table (or one of its columns). */
  const referencing = (tableId: Id, columnId?: Id): Relation[] =>
    before.relations.filter(
      (r) =>
        r.to.tableId === tableId &&
        r.from.tableId !== tableId &&
        aT.has(r.from.tableId) &&
        (columnId === undefined || r.to.columnIds.includes(columnId)),
    );
  const childNames = (rels: Relation[]) => [...new Set(rels.map((r) => aT.get(r.from.tableId)?.name ?? "?"))];

  for (const t of dropped) {
    const names = new Set(t.columns.map((c) => c.name));
    const twin = added.find((n) => {
      const shared = n.columns.filter((c) => names.has(c.name)).length;
      return shared >= 2 && shared / Math.max(t.columns.length, n.columns.length) >= 0.6;
    });
    if (twin)
      add({
        code: "POSSIBLE_RENAME_TABLE",
        severity: "danger",
        tables: [t.name, twin.name],
        message: `${t.name} is dropped and ${twin.name} is created with mostly the same columns.`,
        whyItMatters: `If this was meant as a rename, the migration deletes every row in ${t.name} and ${twin.name} starts empty.`,
        saferAlternative: `Rename the table instead (renameTable ${t.name} → ${twin.name}), which keeps the rows.`,
      });
    add({
      code: "DROP_TABLE",
      severity: "danger",
      tables: [t.name],
      message: `Drops table ${t.name} and all of its rows.`,
      whyItMatters: "Dropped data can only be recovered from a backup, and code that still reads the table starts failing.",
      saferAlternative: `Deploy code that no longer uses the table first, take a backup (or rename it to ${t.name}_deprecated), and drop it in a later release.`,
    });
    const refs = referencing(t.id);
    if (refs.length)
      add({
        code: "REFERENCED_BY_OTHER_TABLES",
        severity: "danger",
        tables: [t.name, ...childNames(refs)],
        message: `${t.name} is referenced by ${childNames(refs).join(", ")}; those foreign keys are removed with it.`,
        whyItMatters: "The referencing rows keep their key values, but nothing guarantees they point at anything any more.",
        saferAlternative: "Decide what happens to the referencing rows (delete, re-point or clear the keys) before dropping the parent.",
      });
  }

  for (const t of kept) {
    const prev = bT.get(t.id)!;
    if (prev.name !== t.name)
      add({
        code: "RENAME_TABLE",
        severity: "info",
        tables: [t.name],
        message: `Renames table ${prev.name} to ${t.name}.`,
        whyItMatters: "The rename is quick and keeps the data, but running code that uses the old name fails right away.",
        saferAlternative: `Ship code that works with either name first, or keep a view named ${prev.name} during the switch.`,
      });

    const droppedCols = prev.columns.filter((c) => !col(t, c.id));
    const addedCols = t.columns.filter((c) => !col(prev, c.id));

    for (const c of droppedCols) {
      const twin = addedCols.find((n) => sameTypeShape(c.type, n.type));
      if (twin)
        add({
          code: "POSSIBLE_RENAME_COLUMN",
          severity: "danger",
          tables: [t.name],
          columns: [`${t.name}.${c.name}`, `${t.name}.${twin.name}`],
          message: `${t.name}.${c.name} is dropped and ${t.name}.${twin.name} of the same type is added.`,
          whyItMatters: `If this was meant as a rename, every value in ${c.name} is lost and ${twin.name} starts empty.`,
          saferAlternative: `Rename the column instead (renameColumn ${c.name} → ${twin.name}), which keeps the values.`,
        });
      add({
        code: "DROP_COLUMN",
        severity: "danger",
        tables: [t.name],
        columns: [`${t.name}.${c.name}`],
        message: `Drops column ${t.name}.${c.name} and its data.`,
        whyItMatters: "The values are gone, and queries that still select the column fail.",
        saferAlternative: "Expand and contract: stop reading and writing the column in code, deploy, then drop it in a later migration.",
      });
      const refs = referencing(t.id, c.id);
      if (refs.length)
        add({
          code: "REFERENCED_BY_OTHER_TABLES",
          severity: "danger",
          tables: [t.name, ...childNames(refs)],
          columns: [`${t.name}.${c.name}`],
          message: `${t.name}.${c.name} is referenced by foreign keys from ${childNames(refs).join(", ")}.`,
          whyItMatters: "Those foreign keys are dropped too, so the referencing rows lose their integrity check.",
          saferAlternative: "Move the references to another key (or drop them deliberately) in an earlier step.",
        });
    }

    for (const c of addedCols) {
      if (!c.nullable && !c.default)
        add({
          code: "ADD_NOT_NULL_WITHOUT_DEFAULT",
          severity: pg ? "danger" : "warning",
          tables: [t.name],
          columns: [`${t.name}.${c.name}`],
          message: `Adds NOT NULL column ${t.name}.${c.name} without a default.`,
          whyItMatters: pg
            ? "PostgreSQL rejects the ALTER if the table already has rows, because they would hold NULL."
            : "MySQL fills existing rows with the type's implicit default (0, an empty string, a zero date), which is rarely a meaningful value.",
          saferAlternative: `Add ${c.name} as nullable, backfill it, then make it NOT NULL. Or give it a default.`,
        });
      if (pg && c.default?.kind === "uuid")
        add({
          code: "ADD_COLUMN_VOLATILE_DEFAULT",
          severity: "warning",
          tables: [t.name],
          columns: [`${t.name}.${c.name}`],
          message: `Adds ${t.name}.${c.name} with a gen_random_uuid() default.`,
          whyItMatters:
            "A volatile default is computed for every existing row, so PostgreSQL rewrites the table under an ACCESS EXCLUSIVE lock (reads and writes wait).",
          saferAlternative: "Add the column without a default, then set the default and backfill existing rows in batches.",
        });
    }

    for (const c of t.columns) {
      const p = col(prev, c.id);
      if (!p) continue;
      const cols = [`${t.name}.${c.name}`];
      if (p.name !== c.name)
        add({
          code: "RENAME_COLUMN",
          severity: "info",
          tables: [t.name],
          columns: cols,
          message: `Renames column ${t.name}.${p.name} to ${c.name}.`,
          whyItMatters: "The rename keeps the data, but running code that uses the old column name fails right away.",
          saferAlternative: `Deploy code that handles both names first, or add ${c.name}, write to both, backfill, then drop ${p.name}.`,
        });

      if (p.nullable && !c.nullable)
        add({
          code: "SET_NOT_NULL",
          severity: "danger",
          tables: [t.name],
          columns: cols,
          message: `Makes ${t.name}.${c.name} NOT NULL.`,
          whyItMatters: pg
            ? "The ALTER fails if any row holds NULL, and it scans the whole table under an ACCESS EXCLUSIVE lock."
            : "MySQL rebuilds the table, and in strict mode the ALTER fails if any row holds NULL.",
          saferAlternative: pg
            ? `Backfill NULLs first. Then ADD CONSTRAINT ... CHECK (${c.name} IS NOT NULL) NOT VALID, VALIDATE CONSTRAINT (does not block writes), and SET NOT NULL, which PostgreSQL 12+ completes without another scan.`
            : `Backfill NULLs in batches first (UPDATE ... SET ${c.name} = ... WHERE ${c.name} IS NULL), then change the column.`,
        });

      const change = classifyTypeChange(p.type, c.type, dialect, enumValuesChanged);
      const from = typeLabel(p.type, before.enums);
      const to = typeLabel(c.type, after.enums);
      const rewriteWhy = pg
        ? "PostgreSQL rewrites the table and its indexes under an ACCESS EXCLUSIVE lock: reads and writes wait until it finishes."
        : "MySQL usually copies the table for a column type change, blocking writes while it runs.";
      const expand = `Expand and contract: add a new ${to} column, write to both, backfill in batches, switch reads, then drop the old column.`;
      if (change.kind === "narrowing")
        add({
          code: "TYPE_NARROWING",
          severity: "danger",
          tables: [t.name],
          columns: cols,
          message: `Changes ${t.name}.${c.name} from ${from} to ${to}: ${change.reason}.`,
          whyItMatters: `Existing values may not fit: the ALTER fails, or (MySQL without strict mode) silently truncates them. ${rewriteWhy}`,
          saferAlternative: `Check that every value fits first. ${expand}`,
        });
      else if (change.kind === "enum")
        add({
          code: "ENUM_CONVERSION",
          severity: change.risky ? "danger" : "warning",
          tables: [t.name],
          columns: cols,
          message: `Changes ${t.name}.${c.name} from ${from} to ${to} (${change.reason}).`,
          whyItMatters: `${change.risky ? "Rows whose value is not valid in the new type make the ALTER fail. " : ""}${rewriteWhy}`,
          saferAlternative: expand,
        });
      else if (change.kind === "rewrite")
        add({
          code: "TYPE_REWRITE",
          severity: "warning",
          tables: [t.name],
          columns: cols,
          message: `Changes ${t.name}.${c.name} from ${from} to ${to} (${change.reason}).`,
          whyItMatters: rewriteWhy,
          saferAlternative: expand,
        });

      if (change.kind !== "none" && change.kind !== "metadata") {
        const refs = referencing(t.id, c.id);
        if (refs.length)
          add({
            code: "REFERENCED_BY_OTHER_TABLES",
            severity: "danger",
            tables: [t.name, ...childNames(refs)],
            columns: cols,
            message: `${t.name}.${c.name} changes type but is referenced by foreign keys from ${childNames(refs).join(", ")}.`,
            whyItMatters:
              "The foreign keys are dropped and recreated around the change, and recreating them fails unless the referencing columns have the same type.",
            saferAlternative: "Change the referencing columns in the same migration, or keep the key type unchanged.",
          });
      }

      const singlePk = t.primaryKey.length === 1 && t.primaryKey[0] === c.id;
      if (!p.unique && c.unique && !singlePk) uniqueFinding(t, [c.name]);
    }

    // New (or redefined) indexes on an existing table.
    for (const i of t.indexes) {
      const old = prev.indexes.find((x) => x.id === i.id);
      if (old && old.unique === i.unique && deepEqual(old.columns, i.columns)) continue;
      const names = i.columns.map((id) => colName(t, id));
      const onExistingData = i.columns.every((id) => col(prev, id));
      if (i.unique && onExistingData) uniqueFinding(t, names, i.name);
      else if (pg)
        add({
          code: "INDEX_WITHOUT_CONCURRENTLY",
          severity: "warning",
          tables: [t.name],
          columns: names.map((n) => `${t.name}.${n}`),
          message: `Creates index ${i.name} on ${t.name} (${names.join(", ")}) without CONCURRENTLY.`,
          whyItMatters: "CREATE INDEX holds a SHARE lock: inserts, updates and deletes on the table wait until the index is built.",
          saferAlternative: `Run CREATE ${i.unique ? "UNIQUE " : ""}INDEX CONCURRENTLY ${i.name} ON ${t.name} (${names.join(", ")}) on its own, outside a transaction (CONCURRENTLY cannot run inside BEGIN/COMMIT).`,
        });
    }
  }

  function uniqueFinding(t: Table, names: string[], indexName?: string) {
    const list = names.join(", ");
    add({
      code: "ADD_UNIQUE",
      severity: "warning",
      tables: [t.name],
      columns: names.map((n) => `${t.name}.${n}`),
      message: `Adds a unique constraint on ${t.name} (${list}).`,
      whyItMatters: `It fails if existing rows already hold duplicate values.${
        pg ? " Building the unique index holds a SHARE lock that blocks writes until it finishes." : ""
      }`,
      saferAlternative: pg
        ? `Find duplicates first (GROUP BY ${list} HAVING count(*) > 1). Then CREATE UNIQUE INDEX CONCURRENTLY${
            indexName ? ` ${indexName}` : ""
          } outside a transaction and, if you need a constraint, ALTER TABLE ${t.name} ADD CONSTRAINT ... UNIQUE USING INDEX.`
        : `Find and fix duplicates first (GROUP BY ${list} HAVING count(*) > 1).`,
    });
  }

  // Foreign keys added over columns that already held data.
  for (const r of after.relations) {
    if (bR.has(r.id)) continue;
    const child = aT.get(r.from.tableId);
    const parent = aT.get(r.to.tableId);
    const childPrev = child && bT.get(child.id);
    if (!child || !parent || !childPrev) continue;
    if (!r.from.columnIds.every((id) => col(childPrev, id))) continue;
    const names = r.from.columnIds.map((id) => colName(child, id));
    add({
      code: "ADD_FOREIGN_KEY",
      severity: "warning",
      tables: [child.name, parent.name],
      columns: names.map((n) => `${child.name}.${n}`),
      message: `Adds foreign key ${r.name} from ${child.name} (${names.join(", ")}) to ${parent.name} on existing data.`,
      whyItMatters: pg
        ? `PostgreSQL checks every existing row and fails if one points at a missing ${parent.name} row; the check holds a SHARE ROW EXCLUSIVE lock that blocks writes to both tables.`
        : `With foreign_key_checks on, InnoDB adds a foreign key by copying the table, and fails if a row points at a missing ${parent.name} row.`,
      saferAlternative: pg
        ? `Clean up orphan rows first, then ADD CONSTRAINT ${r.name} ... NOT VALID (instant) and run VALIDATE CONSTRAINT ${r.name} separately, which does not block writes.`
        : "Find and fix orphan rows first (LEFT JOIN the parent WHERE the parent key IS NULL), and run it at a quiet time.",
    });
  }

  for (const e of after.enums) {
    const prev = bE.get(e.id);
    if (!prev) continue;
    const removed = prev.values.filter((v) => !e.values.includes(v));
    const addedValues = e.values.filter((v) => !prev.values.includes(v));
    const users = before.tables.flatMap((t) =>
      t.columns.filter((c) => c.type.kind === "enum" && c.type.enumId === e.id).map((c) => `${t.name}.${c.name}`),
    );
    const quoted = (vs: string[]) => vs.map((v) => `'${v}'`).join(", ");
    if (removed.length)
      add({
        code: "ENUM_VALUE_REMOVED",
        severity: users.length ? "danger" : "warning",
        tables: [...new Set(users.map((u) => u.split(".")[0]!))],
        columns: users,
        message: `Removes ${quoted(removed)} from enum ${e.name}${users.length ? `, used by ${users.join(", ")}` : ""}.`,
        whyItMatters: pg
          ? "PostgreSQL cannot drop a value from an enum type in place, and rows that still hold the value block the change."
          : "In strict mode the column change fails if a row holds a removed value; without strict mode those rows become an empty string.",
        saferAlternative: pg
          ? "UPDATE rows that hold the value to another one first. Then create a new type, ALTER COLUMN ... TYPE new_type USING col::text::new_type, and drop the old type."
          : "UPDATE rows that hold the value to another one first, then change the column.",
      });
    if (pg && addedValues.length)
      add({
        code: "ENUM_VALUE_ADDED",
        severity: "info",
        tables: [],
        message: `Adds ${quoted(addedValues)} to enum ${e.name}.`,
        whyItMatters:
          "ALTER TYPE ... ADD VALUE is quick, but the new value cannot be used until the transaction commits (and before PostgreSQL 12 it cannot run inside a transaction block at all).",
        saferAlternative: "Add the value in one migration and start using it in a later one.",
      });
  }

  return adjustForRows(findings, options).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

function adjustForRows(findings: SafetyFinding[], options: SafetyOptions): SafetyFinding[] {
  const counts = new Map(Object.entries(options.rowCounts ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  if (!counts.size) return findings;
  const large = options.largeTableRows ?? DEFAULT_LARGE_TABLE_ROWS;
  return findings.map((f) => {
    const rows = f.tables.map((t) => counts.get(t.toLowerCase())).find((n) => n !== undefined && Number.isFinite(n));
    if (rows === undefined) return f;
    const n = Math.max(0, Math.round(rows));
    if (n === 0 && DATA_DEPENDENT.has(f.code) && f.severity !== "info")
      return { ...f, rows: n, severity: "info" as const, message: `${f.message} The table is empty, so no rows are at risk.` };
    if (n >= large && SIZE_DEPENDENT.has(f.code) && f.severity !== "danger")
      return {
        ...f,
        rows: n,
        severity: "danger" as const,
        message: `${f.message} About ${n.toLocaleString("en-US")} rows: expect a long lock.`,
      };
    return { ...f, rows: n };
  });
}

export interface SafetyCounts {
  danger: number;
  warning: number;
  info: number;
}

export function countFindings(findings: SafetyFinding[]): SafetyCounts {
  const c: SafetyCounts = { danger: 0, warning: 0, info: 0 };
  for (const f of findings) c[f.severity]++;
  return c;
}

export function formatCounts(c: SafetyCounts): string {
  const parts = [
    c.danger ? `${c.danger} danger` : "",
    c.warning ? `${c.warning} warning${c.warning === 1 ? "" : "s"}` : "",
    c.info ? `${c.info} info` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "no findings";
}

/** The findings as SQL comment lines, for the top of a migration file. */
export function findingsToSqlComments(findings: SafetyFinding[]): string[] {
  const lines = [`-- Safety check: ${formatCounts(countFindings(findings))}`];
  for (const f of findings) {
    lines.push(`-- [${f.severity.toUpperCase()}] ${f.code}: ${f.message}`);
    lines.push(`--   Why: ${f.whyItMatters}`);
    if (f.saferAlternative) lines.push(`--   Safer: ${f.saferAlternative}`);
  }
  return lines.map((l) => l.replace(/[\r\n]+/g, " "));
}

/** The findings as Markdown, for a pull request description. */
export function findingsToMarkdown(findings: SafetyFinding[]): string {
  if (!findings.length) return "**Safety check:** no risky steps found.";
  const label: Record<Severity, string> = { danger: "🔴 danger", warning: "🟠 warning", info: "🔵 info" };
  return [
    `**Safety check:** ${formatCounts(countFindings(findings))}`,
    "",
    ...findings.map(
      (f) =>
        `- ${label[f.severity]} \`${f.code}\`: ${f.message}${f.saferAlternative ? `\n  - Safer: ${f.saferAlternative}` : ""}`,
    ),
  ].join("\n");
}
