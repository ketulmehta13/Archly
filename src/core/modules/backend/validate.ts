import { junctionInfo } from "../../schema/cardinality";
import type { SpecIssue } from "../../spec/issues";
import type { Spec } from "../../spec/types";
import type { BackendOp } from "./ops";
import { CRON, pathParams } from "./ops";
import { endpointLabel } from "./schema";

/**
 * Backend validator: broken references (tables, columns, roles), risky
 * choices (public writes) and gaps (tables without endpoints, missing env
 * vars for the chosen auth). Fixes are plain backend ops.
 */

const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Env vars the chosen stack and auth always need. */
export function requiredEnvVars(spec: Spec): { name: string; description: string; secret: boolean }[] {
  const b = spec.backend;
  const out = [{ name: "DATABASE_URL", description: "Database connection string.", secret: true }];
  if (b.auth.strategy === "session")
    out.push({ name: "SESSION_SECRET", description: "Signs session cookies (32+ random characters).", secret: true });
  if (b.auth.strategy === "jwt")
    out.push({ name: "JWT_SECRET", description: "Signs access tokens (32+ random characters).", secret: true });
  for (const p of b.auth.strategy === "oauth" ? b.auth.providers : []) {
    const key = p.toUpperCase();
    out.push({ name: `${key}_CLIENT_ID`, description: `${p} OAuth client id.`, secret: false });
    out.push({ name: `${key}_CLIENT_SECRET`, description: `${p} OAuth client secret.`, secret: true });
  }
  return out;
}

export function validateBackend(spec: Spec): SpecIssue[] {
  const b = spec.backend;
  const issues: SpecIssue[] = [];
  const add = (issue: Omit<SpecIssue, "module">) => issues.push({ module: "backend", ...issue });
  const tables = new Map(spec.database.tables.map((t) => [t.id, t]));
  const roles = new Set(spec.requirements.roles.map((r) => r.id));

  for (const e of b.endpoints) {
    const label = endpointLabel(e);
    const missing = e.tables.filter((id) => !tables.has(id));
    if (missing.length)
      add({
        id: `be:endpoint-missing-table:${e.id}`,
        rule: "endpoint-missing-table",
        severity: "error",
        title: "Endpoint uses a deleted table",
        message: `${label} uses ${missing.length} table${missing.length === 1 ? "" : "s"} that no longer exist${missing.length === 1 ? "s" : ""}.`,
        target: { kind: "endpoint", id: e.id },
        fix: {
          label: "Unlink deleted tables",
          ops: [{ op: "updateEndpoint", endpoint: e.id, tables: e.tables.filter((id) => tables.has(id)) }] as BackendOp[],
        },
      });
    const badFields = [...e.request, ...e.response].filter(
      (f) => f.source && !tables.get(f.source.tableId)?.columns.some((c) => c.id === f.source!.columnId),
    );
    if (badFields.length)
      add({
        id: `be:field-missing-column:${e.id}`,
        rule: "field-missing-column",
        severity: "warning",
        title: "Field maps to a missing column",
        message: `${label}: ${badFields.map((f) => f.name).join(", ")} map${badFields.length === 1 ? "s" : ""} to columns that no longer exist.`,
        target: { kind: "endpoint", id: e.id },
        aiPrompt: `Update the fields of ${label} to match the current database.`,
      });
    if (!e.authRequired && WRITE.has(e.method))
      add({
        id: `be:public-write:${e.id}`,
        rule: "public-write",
        severity: "warning",
        title: "Public endpoint changes data",
        message: `${label} changes data but does not require sign-in.`,
        target: { kind: "endpoint", id: e.id },
        fix: { label: "Require sign-in", ops: [{ op: "updateEndpoint", endpoint: e.id, authRequired: true }] as BackendOp[] },
      });
    if (e.roles.some((r) => !roles.has(r)))
      add({
        id: `be:endpoint-missing-role:${e.id}`,
        rule: "endpoint-missing-role",
        severity: "warning",
        title: "Endpoint allows a deleted role",
        message: `${label} lists a role that no longer exists.`,
        target: { kind: "endpoint", id: e.id },
        fix: {
          label: "Remove deleted roles",
          ops: [{ op: "updateEndpoint", endpoint: e.id, roles: e.roles.filter((r) => roles.has(r)) }] as BackendOp[],
        },
      });
    const params = pathParams(e.path);
    if (new Set(params).size !== params.length)
      add({
        id: `be:duplicate-param:${e.id}`,
        rule: "duplicate-param",
        severity: "error",
        title: "Path repeats a parameter",
        message: `${label} uses the same :param twice.`,
        target: { kind: "endpoint", id: e.id },
      });
  }

  // Tables an MVP feature needs, or any entity table, without a single endpoint.
  if (b.endpoints.length > 0) {
    const used = new Set(b.endpoints.flatMap((e) => e.tables));
    for (const t of spec.database.tables) {
      if (used.has(t.id) || junctionInfo(spec.database, t)) continue;
      add({
        id: `be:table-no-endpoint:${t.id}`,
        rule: "table-no-endpoint",
        severity: "info",
        title: "Table without endpoints",
        message: `Nothing in the API reads or writes '${t.name}'.`,
        target: { kind: "table", id: t.id },
        fix: { label: `Generate CRUD for ${t.name}`, ops: [{ op: "generateCrud", table: t.name }] as BackendOp[] },
      });
    }
  } else if (spec.database.tables.length > 0) {
    add({
      id: "be:no-endpoints",
      rule: "no-endpoints",
      severity: "warning",
      title: "No endpoints yet",
      message: "The database has tables but the API has no endpoints.",
      fix: {
        label: "Generate CRUD for every table",
        ops: spec.database.tables
          .filter((t) => !junctionInfo(spec.database, t))
          .map((t) => ({ op: "generateCrud", table: t.name })) as BackendOp[],
      },
      aiPrompt: "Design the API endpoints this app needs, starting with the MVP features.",
      primary: true,
    });
  }

  for (const p of b.permissions)
    if (!roles.has(p.roleId))
      add({
        id: `be:permission-missing-role:${p.roleId}:${p.resource}`,
        rule: "permission-missing-role",
        severity: "warning",
        title: "Permission for a deleted role",
        message: `A permission on '${p.resource}' belongs to a role that no longer exists.`,
      });

  if (b.endpoints.length > 0 && spec.requirements.roles.length > 1 && b.permissions.length === 0)
    add({
      id: "be:no-permissions",
      rule: "no-permissions",
      severity: "info",
      title: "No permissions defined",
      message: "The app has several roles but no permission matrix: every signed-in user can do everything.",
      aiPrompt: "Fill in the permission matrix for each role and resource.",
    });

  for (const j of b.jobs) {
    if (j.trigger === "schedule" && !CRON.test(j.schedule.trim()))
      add({
        id: `be:job-bad-cron:${j.id}`,
        rule: "job-bad-cron",
        severity: "error",
        title: "Job schedule is not a cron expression",
        message: `'${j.name}' needs a 5-field cron schedule such as "0 2 * * *".`,
        target: { kind: "job", id: j.id },
      });
    if (j.tables.some((id) => !tables.has(id)))
      add({
        id: `be:job-missing-table:${j.id}`,
        rule: "job-missing-table",
        severity: "warning",
        title: "Job uses a deleted table",
        message: `'${j.name}' uses a table that no longer exists.`,
        target: { kind: "job", id: j.id },
        fix: {
          label: "Unlink deleted tables",
          ops: [{ op: "updateJob", job: j.id, tables: j.tables.filter((id) => tables.has(id)) }] as BackendOp[],
        },
      });
  }

  const have = new Set(b.envVars.map((v) => v.name));
  const missingEnv = requiredEnvVars(spec).filter((v) => !have.has(v.name));
  if (missingEnv.length && (b.endpoints.length > 0 || b.envVars.length > 0))
    add({
      id: "be:missing-env",
      rule: "missing-env",
      severity: "info",
      title: "Missing environment variables",
      message: `The chosen setup needs ${missingEnv.map((v) => v.name).join(", ")}.`,
      fix: {
        label: `Add ${missingEnv.length} env var${missingEnv.length === 1 ? "" : "s"}`,
        ops: missingEnv.map((v) => ({ op: "addEnvVar", ...v })) as BackendOp[],
      },
    });

  return issues;
}
