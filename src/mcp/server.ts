import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { exportSchema, generateMigration } from "@/core/codegen";
import { ImportError, importSchema } from "@/core/import";
import { lintSchema } from "@/core/lint";
import { applyOps, expandOps } from "@/core/ops/apply";
import { summarizeDiff } from "@/core/ops/changes";
import { describeOp } from "@/core/ops/describe";
import { parseOps } from "@/core/ops/draft";
import { formatIssuesForLlm } from "@/core/ops/issues";
import type { OpError, OpWarning } from "@/core/ops/issues";
import { CONVENTIONS, OP_REFERENCE, OP_SHAPES } from "@/core/ops/reference";
import type { Op } from "@/core/ops/types";
import { countFindings, findingsToMarkdown, formatCounts } from "@/core/safety";
import type { SafetyFinding } from "@/core/safety";
import { schemaToText } from "@/core/schema/describe";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import { DIALECTS, emptySchema } from "@/core/schema/types";
import type { Schema } from "@/core/schema/types";
import { deepEqual } from "@/core/util";
import { parseSchemaJson, Project, ToolError } from "./project";

/**
 * Archly as an MCP server, in file mode: a coding agent edits the schema in
 * `archly.schema.json` (or an older `draftdb.schema.json`) with the same ops, validator, linter, code generators
 * and migration safety check as the web app. Every change goes through
 * `applyOps`; nothing outside the project folder is touched.
 */

export interface ServerOptions {
  /** Project folder; every path the client gives is resolved inside it. */
  root: string;
  version?: string;
}

const instructions = (schemaFile: string) => `Archly edits a relational database schema stored in ${schemaFile} in the project folder.
Workflow: get_schema to read it, describe_ops for the op format, propose_ops to validate a change and preview its diff, migration and safety findings without saving, then apply_ops with the same ops to save it as a new version. undo returns to the previous version. export writes SQL, Prisma, Mongoose, JSON or a migration between versions. Start a project with init_schema or import_schema (from a .sql, schema.prisma or Archly .json file).`;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

/** Runs a handler and turns expected failures into tool errors the agent can read and act on. */
function run<A>(fn: (args: A) => string | ToolResult) {
  return async (args: A): Promise<ToolResult> => {
    try {
      const r = fn(args);
      return typeof r === "string" ? ok(r) : r;
    } catch (e) {
      if (e instanceof ToolError) return fail(e.message);
      return fail(`Internal error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
}

const opsInput = z
  .array(z.unknown())
  .max(100)
  .describe("Ops in Archly's op format (see describe_ops). Applied in order, by name.");

type Check =
  | { ok: true; ops: Op[]; after: Schema; warnings: OpWarning[] }
  | { ok: false; errors: OpError[]; raw: unknown[] };

function check(schema: Schema, raw: unknown[]): Check {
  const parsed = parseOps(raw);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, raw };
  const r = applyOps(schema, parsed.value);
  if (!r.ok) return { ok: false, errors: r.errors, raw };
  return { ok: true, ops: expandOps(schema, parsed.value), after: r.schema, warnings: r.warnings };
}

function errorReport(c: Extract<Check, { ok: false }>): string {
  const kinds = new Set<string>();
  for (const e of c.errors) {
    if (e.code !== "INVALID_SHAPE" && e.code !== "MISSING_FIELD") continue;
    const kind = (c.raw[e.opIndex] as { op?: unknown } | undefined)?.op;
    if (typeof kind === "string" && OP_SHAPES[kind]) kinds.add(kind);
  }
  const shapes = [...kinds].map((k) => `  ${k}: ${OP_SHAPES[k]}`).join("\n");
  return [
    `Invalid: ${c.errors.length} error${c.errors.length === 1 ? "" : "s"}. Nothing was changed.`,
    formatIssuesForLlm(c.errors),
    shapes ? `\nExpected shapes:\n${shapes}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function findingsBlock(findings: SafetyFinding[]): string {
  return findings.length ? findingsToMarkdown(findings) : "**Safety check:** no risky steps found.";
}

function changeReport(before: Schema, c: Extract<Check, { ok: true }>): string {
  const summary = summarizeDiff(before, c.after);
  const migration = generateMigration(before, c.after);
  const lines = [
    `Changes: ${summary.parts.join(" · ") || "none"}`,
    "",
    "Ops:",
    ...c.ops.map((op, i) => `  ${i + 1}. ${describeOp(op)}`),
  ];
  if (c.warnings.length) lines.push("", "Warnings:", ...c.warnings.map((w) => `  - [${w.code}] ${w.message}`));
  lines.push("", findingsBlock(migration.findings));
  if (migration.statements.length)
    lines.push("", `Migration (${plural(migration.statements.length, "statement")}):`, "```sql", migration.sql.trimEnd(), "```");
  return lines.join("\n");
}

/** Records hand edits (or a schema file with no history) as a version so diffs and undo stay correct. */
function baseline(project: Project, current: Schema): void {
  const head = project.head();
  if (head === null) project.save(current, "Initial schema", null);
  else if (!deepEqual(project.version(head).schema, current)) project.save(current, "Edits made outside Archly", head);
}

function versionLabel(project: Project, n: number | null): string {
  if (n === null) return "no saved version";
  const v = project.versions().find((x) => x.n === n);
  return v ? `version ${v.n} (${v.label})` : `version ${n}`;
}

function inferFormat(path: string): "sql" | "prisma" | "json" {
  if (/\.prisma$/i.test(path)) return "prisma";
  if (/\.json$/i.test(path)) return "json";
  return "sql";
}

export function createServer({ root, version = "0.0.0" }: ServerOptions): McpServer {
  const project = new Project(root);
  const server = new McpServer({ name: "archly", version }, { instructions: instructions(project.schemaFile) });

  server.registerTool(
    "init_schema",
    {
      title: "Create an empty schema",
      description: `Creates an empty ${project.schemaFile} for the given dialect. Fails if the file already exists.`,
      inputSchema: { dialect: z.enum(DIALECTS).default("postgres") },
    },
    run(({ dialect }: { dialect: (typeof DIALECTS)[number] }) => {
      if (project.hasSchema()) throw new ToolError(`${project.schemaFile} already exists. Use get_schema to read it.`);
      const v = project.save(emptySchema(dialect), "Empty schema", null);
      return `Created ${project.schemaFile} (${DIALECT_LABEL[dialect]}, empty) as version ${v.n}.`;
    }),
  );

  server.registerTool(
    "import_schema",
    {
      title: "Import a schema from SQL, Prisma or JSON",
      description: `Builds the schema from a file in the project: SQL DDL (.sql), a Prisma schema (.prisma) or a Archly JSON export (.json). SQL is parsed, never executed. Replaces ${project.schemaFile} as a new version (undo restores the previous one).`,
      inputSchema: {
        path: z.string().max(1024).describe("File path, relative to the project folder."),
        format: z.enum(["sql", "prisma", "json"]).optional().describe("Defaults from the file extension."),
        dialect: z.enum(DIALECTS).optional().describe("Target dialect for SQL/Prisma; detected when omitted."),
      },
      annotations: { destructiveHint: false },
    },
    run(({ path, format, dialect }: { path: string; format?: "sql" | "prisma" | "json"; dialect?: (typeof DIALECTS)[number] }) => {
      const text = project.readText(path);
      const fmt = format ?? inferFormat(path);
      let schema: Schema;
      let warnings: string[] = [];
      if (fmt === "json") schema = parseSchemaJson(text, path);
      else {
        try {
          ({ schema, warnings } = importSchema(text, fmt, dialect));
        } catch (e) {
          if (e instanceof ImportError) throw new ToolError(e.message);
          throw e;
        }
      }
      const replacing = project.hasSchema();
      if (replacing) baseline(project, project.readSchema());
      const v = project.save(schema, `Import from ${path}`);
      const lines = [
        `Imported ${path} as version ${v.n}: ${schema.tables.length} tables, ${schema.enums.length} enums, ${schema.relations.length} relations (${DIALECT_LABEL[schema.dialect]}).`,
      ];
      if (replacing) lines.push("This replaced the previous schema; call undo to go back.");
      if (warnings.length)
        lines.push("", `Warnings (${warnings.length}):`, ...warnings.slice(0, 30).map((w) => `  - ${w}`));
      if (warnings.length > 30) lines.push(`  … and ${warnings.length - 30} more.`);
      return lines.join("\n");
    }),
  );

  server.registerTool(
    "get_schema",
    {
      title: "Read the schema",
      description: "Returns the current schema as a readable summary (default) or as Archly JSON.",
      inputSchema: { format: z.enum(["text", "json"]).default("text") },
      annotations: { readOnlyHint: true },
    },
    run(({ format }: { format: "text" | "json" }) => {
      const schema = project.readSchema();
      if (format === "json") return exportSchema(schema, "json");
      const head = project.head();
      return `${project.schemaFile} · ${DIALECT_LABEL[schema.dialect]} · ${schema.tables.length} tables · ${versionLabel(project, head)}\n\n${schemaToText(schema)}`;
    }),
  );

  server.registerTool(
    "describe_ops",
    {
      title: "Describe the op format",
      description: "The JSON format of every op that propose_ops and apply_ops accept, with column types, defaults, relation rules and design conventions.",
      annotations: { readOnlyHint: true },
    },
    run(() => {
      const dialect = project.hasSchema() ? project.readSchema().dialect : null;
      const mysql =
        dialect === "mysql"
          ? "\n\nMySQL notes: timestamps must use withTimezone false; text/json/binary columns cannot be indexed, unique or have literal defaults."
          : "";
      return `${OP_REFERENCE}\n\n${CONVENTIONS}${mysql}\n\nPass ops as a JSON array to propose_ops (check only) or apply_ops (save).`;
    }),
  );

  server.registerTool(
    "propose_ops",
    {
      title: "Check a change without saving it",
      description: "Validates ops against the current schema and returns the change summary, validation errors or warnings, the migration SQL and the migration safety findings. Saves nothing.",
      inputSchema: { ops: opsInput },
      annotations: { readOnlyHint: true },
    },
    run(({ ops }: { ops: unknown[] }) => {
      const before = project.readSchema();
      const c = check(before, ops);
      if (!c.ok) return ok(errorReport(c));
      return `Valid: ${c.ops.length} op${c.ops.length === 1 ? "" : "s"} would apply.\n${changeReport(before, c)}\n\nNothing was saved. Call apply_ops with the same ops to save this change.`;
    }),
  );

  server.registerTool(
    "apply_ops",
    {
      title: "Apply and save a change",
      description: `Validates ops and, if every op is valid, saves the result to ${project.schemaFile} as a new version (undo restores the previous one). Invalid ops change nothing.`,
      inputSchema: {
        ops: opsInput,
        label: z.string().max(200).optional().describe("Short description for the version history."),
      },
      annotations: { destructiveHint: false },
    },
    run(({ ops, label }: { ops: unknown[]; label?: string }) => {
      const before = project.readSchema();
      const c = check(before, ops);
      if (!c.ok) return fail(errorReport(c));
      if (!c.ops.length) return "No ops given; nothing changed.";
      baseline(project, before);
      const name = label?.trim() || c.ops.map(describeOp).join("; ");
      const v = project.save(c.after, name);
      const counts = countFindings(generateMigration(before, c.after).findings);
      return `Saved as version ${v.n}. Safety: ${formatCounts(counts)}.\n${changeReport(before, c)}`;
    }),
  );

  server.registerTool(
    "lint_schema",
    {
      title: "Lint the schema",
      description: "Design checks: missing primary keys, unindexed foreign keys, redundant indexes, missing timestamps, naming drift and more. Issues with a fix include ops you can pass to apply_ops.",
      annotations: { readOnlyHint: true },
    },
    run(() => {
      const schema = project.readSchema();
      const issues = lintSchema(schema);
      if (!issues.length) return "No lint issues.";
      const tableName = new Map(schema.tables.map((t) => [t.id, t.name]));
      const lines = [`${issues.length} issue${issues.length === 1 ? "" : "s"}:`];
      for (const i of issues) {
        lines.push(`- [${i.severity}] ${i.rule} on ${tableName.get(i.tableId) ?? "?"}: ${i.message}`, `  ${i.detail}`);
        if (i.fix) lines.push(`  Fix (${i.fix.label}): ${JSON.stringify(i.fix.ops)}`);
      }
      return lines.join("\n");
    }),
  );

  server.registerTool(
    "export",
    {
      title: "Export code or a migration",
      description: "Generates SQL DDL, a Prisma schema, Mongoose models, Archly JSON, or a migration between two versions (with its safety findings). Returns the text, or writes it to `output` inside the project folder.",
      inputSchema: {
        format: z.enum(["sql", "prisma", "mongoose", "json", "migration"]),
        from: z
          .union([z.number().int().positive(), z.literal("empty")])
          .optional()
          .describe('Migration only: the version to migrate from, or "empty". Defaults to the version before the current one.'),
        to: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Migration only: the version to migrate to. Defaults to the current schema."),
        output: z.string().max(1024).optional().describe("File to write, relative to the project folder."),
      },
    },
    run(({ format, from, to, output }: { format: "sql" | "prisma" | "mongoose" | "json" | "migration"; from?: number | "empty"; to?: number; output?: string }) => {
      const current = project.readSchema();
      let text: string;
      let note = "";
      if (format === "migration") {
        const after = to === undefined ? current : project.version(to).schema;
        const head = project.head();
        const defaultFrom = head === null ? "empty" : deepEqual(project.version(head).schema, current) ? (project.version(head).parent ?? "empty") : head;
        const start = from ?? defaultFrom;
        const before = start === "empty" ? emptySchema(after.dialect) : project.version(start).schema;
        const m = generateMigration(before, after);
        if (!m.statements.length) return `No changes between ${start === "empty" ? "an empty database" : `version ${start}`} and ${to === undefined ? "the current schema" : `version ${to}`}.`;
        text = m.sql;
        note = `Migration from ${start === "empty" ? "an empty database" : `version ${start}`} to ${to === undefined ? "the current schema" : `version ${to}`}: ${plural(m.statements.length, "statement")}.\n${findingsBlock(m.findings)}`;
      } else {
        text = exportSchema(current, format);
      }
      if (output) {
        const full = project.writeText(output, text);
        return `${note ? `${note}\n\n` : ""}Wrote ${project.display(full)} (${text.length} characters).`;
      }
      return note ? `${note}\n\n${text}` : text;
    }),
  );

  server.registerTool(
    "list_versions",
    {
      title: "List versions",
      description: "The saved versions of the schema, oldest first, with the current one marked.",
      annotations: { readOnlyHint: true },
    },
    run(() => {
      const versions = project.versions();
      if (!versions.length) return "No versions yet.";
      const head = project.head();
      return versions
        .map((v) => `${v.n === head ? "*" : " "} v${v.n}  ${v.createdAt}  ${v.label}${v.parent !== null ? `  (from v${v.parent})` : ""}`)
        .join("\n");
    }),
  );

  server.registerTool(
    "undo",
    {
      title: "Undo the last change",
      description: `Returns ${project.schemaFile} to the version before the current one. Versions are kept, so an undone change can still be exported or compared.`,
    },
    run(() => {
      const { restored, undone } = project.undo();
      return `Undid version ${undone.n} (${undone.label}). The schema is back to version ${restored.n} (${restored.label}).`;
    }),
  );

  return server;
}
