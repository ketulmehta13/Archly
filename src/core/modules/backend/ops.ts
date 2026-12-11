import { z } from "zod";
import { sameName } from "../../schema/naming";
import type { Table } from "../../schema/types";
import type { Spec } from "../../spec/types";
import {
  assertFreeName,
  cleanName,
  findItem,
  invalid,
  nameInput,
  removeById,
  replaceById,
  runModuleOps,
  uniq,
} from "../common";
import type { ModuleContext } from "../common";
import type { SectionResult } from "../database/ops";
import { crudEndpoints, fieldTypeOf } from "./crud";
import {
  AUTH_STRATEGIES,
  CRUD_ACTIONS,
  endpointLabel,
  FIELD_TYPES,
  HTTP_METHODS,
  JOB_TRIGGERS,
  OAUTH_PROVIDERS,
  STACKS,
} from "./schema";
import type { Backend, CrudAction, Endpoint, Field, HttpMethod, Job } from "./schema";

/**
 * Backend ops. Endpoints are referenced as "METHOD /path" (or id); jobs and
 * env vars by name. Tables, columns and roles are referenced by name and
 * stored as stable ids, so renames never break the API design.
 */

const method = z.enum(HTTP_METHODS);
const pathInput = z.string().trim().min(1).max(200);
const fieldInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  type: z.enum(FIELD_TYPES).optional(),
  required: z.boolean().optional(),
  list: z.boolean().optional(),
  /** "table.column" the field maps to; type defaults to the column's. */
  from: z.string().trim().min(3).max(130).optional(),
});
const names = (max: number) => z.array(nameInput).max(max);
const endpointFields = {
  summary: z.string().trim().max(300).optional(),
  resource: z.string().trim().min(1).max(80).optional(),
  request: z.array(fieldInput).max(60).optional(),
  response: z.array(fieldInput).max(60).optional(),
  authRequired: z.boolean().optional(),
  roles: names(50).optional(),
  tables: names(50).optional(),
};

export const backendOpSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("setStack"), stack: z.enum(STACKS) }),
  z.strictObject({
    op: z.literal("setAuth"),
    strategy: z.enum(AUTH_STRATEGIES).optional(),
    providers: z.array(z.enum(OAUTH_PROVIDERS)).max(OAUTH_PROVIDERS.length).optional(),
  }),
  z.strictObject({ op: z.literal("addEndpoint"), method, path: pathInput, ...endpointFields }),
  z.strictObject({
    op: z.literal("updateEndpoint"),
    endpoint: pathInput,
    method: method.optional(),
    path: pathInput.optional(),
    ...endpointFields,
  }),
  z.strictObject({ op: z.literal("removeEndpoint"), endpoint: pathInput }),
  z.strictObject({
    op: z.literal("generateCrud"),
    table: nameInput,
    actions: z.array(z.enum(CRUD_ACTIONS)).min(1).max(4).optional(),
    /** Roles allowed to call the generated endpoints (also fills the permission matrix). */
    roles: names(50).optional(),
    basePath: z.string().trim().max(60).optional(),
  }),
  z.strictObject({
    op: z.literal("setPermission"),
    role: nameInput,
    resource: z.string().trim().min(1).max(80),
    /** The full set of allowed actions; [] removes the role's access to the resource. */
    actions: z.array(z.enum(CRUD_ACTIONS)).max(4),
  }),
  z.strictObject({
    op: z.literal("addJob"),
    name: nameInput,
    trigger: z.enum(JOB_TRIGGERS),
    schedule: z.string().trim().max(120).optional(),
    description: z.string().max(1000).optional(),
    tables: names(50).optional(),
  }),
  z.strictObject({
    op: z.literal("updateJob"),
    job: nameInput,
    name: nameInput.optional(),
    trigger: z.enum(JOB_TRIGGERS).optional(),
    schedule: z.string().trim().max(120).optional(),
    description: z.string().max(1000).optional(),
    tables: names(50).optional(),
  }),
  z.strictObject({ op: z.literal("removeJob"), job: nameInput }),
  z.strictObject({
    op: z.literal("addEnvVar"),
    name: z.string().trim().min(1).max(80),
    description: z.string().max(300).optional(),
    secret: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal("updateEnvVar"),
    envVar: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().max(300).optional(),
    secret: z.boolean().optional(),
  }),
  z.strictObject({ op: z.literal("removeEnvVar"), envVar: z.string().trim().min(1).max(80) }),
]);

export type BackendOp = z.infer<typeof backendOpSchema>;
type FieldInput = z.infer<typeof fieldInput>;
export const BACKEND_OP_KINDS: readonly string[] = backendOpSchema.options.map((o) => o.shape.op.value);

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;
const PATH_SEGMENT = /^(?:[a-z0-9][a-z0-9._-]*|:[a-zA-Z_][a-zA-Z0-9_]*)$/;

/** Normalizes "/API/Orders/{id}/" to "/api/orders/:id" and rejects odd paths. */
export function normalizePath(raw: string, field = "path"): string {
  let p = raw.trim().replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, ":$1");
  if (!p.startsWith("/")) p = `/${p}`;
  p = p.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  const segments = p.split("/").slice(1);
  const bad = segments.find((s) => s !== "" && !PATH_SEGMENT.test(s.startsWith(":") ? s : s.toLowerCase()));
  if (bad) invalid(`Path segment '${bad}' is not valid. Use lowercase words, dashes and :params, e.g. /api/orders/:id.`, field);
  return `/${segments.map((s) => (s.startsWith(":") ? s : s.toLowerCase())).join("/")}`;
}

/** Path params in order: "/a/:id/b/:slug" → ["id", "slug"]. */
export const pathParams = (path: string) => [...path.matchAll(/:([a-zA-Z_][a-zA-Z0-9_]*)/g)].map((m) => m[1]!);

/** Paths are the same route when they only differ in param names. */
const routeKey = (m: HttpMethod, path: string) => `${m} ${path.replace(/:[^/]+/g, ":")}`;

/** An endpoint by id or "METHOD /path" (param names may differ). */
export function findEndpoint(b: Backend, ref: string, field = "endpoint"): Endpoint {
  const byId = b.endpoints.find((e) => e.id === ref);
  if (byId) return byId;
  const m = /^\s*(GET|POST|PUT|PATCH|DELETE)\s+(\S+)\s*$/i.exec(ref);
  if (m) {
    const key = routeKey(m[1]!.toUpperCase() as HttpMethod, normalizePath(m[2]!, field));
    const hit = b.endpoints.find((e) => routeKey(e.method, e.path) === key);
    if (hit) return hit;
  }
  const known = b.endpoints
    .slice(0, 20)
    .map((e) => `'${endpointLabel(e)}'`)
    .join(", ");
  invalid(
    `Endpoint '${ref}' does not exist. Refer to it as "METHOD /path".${known ? ` Existing: ${known}.` : " There are none yet."}`,
    field,
  );
}

function findTable(spec: Spec, ref: string, field: string): Table {
  const t = spec.database.tables.find((x) => x.id === ref || sameName(x.name, ref));
  return t ?? findItem(spec.database.tables, ref, "Table", field);
}

function toField(spec: Spec, f: FieldInput, field: string): Field {
  let source: Field["source"] = null;
  let type = f.type;
  if (f.from) {
    const [tableName, columnName] = f.from.split(".");
    if (!tableName || !columnName) invalid(`'from' must be "table.column", got '${f.from}'.`, `${field}.from`);
    const t = findTable(spec, tableName, `${field}.from`);
    const c = t.columns.find((x) => x.id === columnName || sameName(x.name, columnName));
    if (!c)
      invalid(
        `Column '${columnName}' does not exist in table '${t.name}'. Columns: ${t.columns.map((x) => x.name).join(", ")}.`,
        `${field}.from`,
      );
    source = { tableId: t.id, columnId: c.id };
    if (!type) type = fieldTypeOf(c.type);
  }
  return { name: f.name, type: type ?? "string", required: f.required ?? false, list: f.list ?? false, source };
}

function fields(spec: Spec, list: FieldInput[] | undefined, key: string): Field[] | undefined {
  if (!list) return undefined;
  const seen = new Set<string>();
  return list.map((f, j) => {
    if (seen.has(f.name)) invalid(`Field '${f.name}' appears twice.`, `${key}[${j}].name`);
    seen.add(f.name);
    return toField(spec, f, `${key}[${j}]`);
  });
}

const roleIds = (spec: Spec, list: string[] | undefined) =>
  list && uniq(list.map((r, j) => findItem(spec.requirements.roles, r, "Role", `roles[${j}]`).id));
const tableIds = (spec: Spec, list: string[] | undefined) =>
  list && uniq(list.map((t, j) => findTable(spec, t, `tables[${j}]`).id));

function assertFreeRoute(b: Backend, m: HttpMethod, path: string, except?: string) {
  const clash = b.endpoints.find((e) => e.id !== except && routeKey(e.method, e.path) === routeKey(m, path));
  if (clash) invalid(`${endpointLabel(clash)} already exists (same route as ${m} ${path}).`, "path");
}

const resourceOf = (path: string) => {
  const segs = path.split("/").filter((s) => s && !s.startsWith(":") && s !== "api" && !/^v\d+$/.test(s));
  return segs[0] ?? "root";
};

const withBackend = (spec: Spec, backend: Backend): Spec => ({ ...spec, backend });

function setPermission(b: Backend, roleId: string, resource: string, actions: CrudAction[]): Backend {
  const rest = b.permissions.filter((p) => !(p.roleId === roleId && p.resource === resource));
  const ordered = CRUD_ACTIONS.filter((a) => actions.includes(a));
  return { ...b, permissions: ordered.length ? [...rest, { roleId, resource, actions: ordered }] : rest };
}

function step(spec: Spec, op: BackendOp, ctx: ModuleContext, warn: (m: string) => void): Spec {
  const b = spec.backend;
  switch (op.op) {
    case "setStack":
      return withBackend(spec, { ...b, stack: op.stack });

    case "setAuth": {
      const strategy = op.strategy ?? b.auth.strategy;
      const providers = op.providers ? uniq(op.providers) : b.auth.providers;
      if (strategy === "oauth" && providers.length === 0)
        invalid("OAuth needs at least one provider, e.g. \"providers\": [\"google\"].", "providers");
      return withBackend(spec, { ...b, auth: { strategy, providers: strategy === "oauth" ? providers : [] } });
    }

    case "addEndpoint": {
      const path = normalizePath(op.path);
      assertFreeRoute(b, op.method, path);
      const endpoint: Endpoint = {
        id: ctx.newId("end"),
        method: op.method,
        path,
        summary: op.summary ?? "",
        resource: op.resource ? cleanName(op.resource) : resourceOf(path),
        request: fields(spec, op.request, "request") ?? [],
        response: fields(spec, op.response, "response") ?? [],
        authRequired: op.authRequired ?? true,
        roles: roleIds(spec, op.roles) ?? [],
        tables: tableIds(spec, op.tables) ?? [],
      };
      if (["GET", "DELETE"].includes(op.method) && endpoint.request.length)
        warn(`${op.method} ${path} has request fields; they are sent as query parameters.`);
      return withBackend(spec, { ...b, endpoints: [...b.endpoints, endpoint] });
    }

    case "updateEndpoint": {
      const e = findEndpoint(b, op.endpoint);
      const m = op.method ?? e.method;
      const path = op.path ? normalizePath(op.path) : e.path;
      if (m !== e.method || path !== e.path) assertFreeRoute(b, m, path, e.id);
      const next: Endpoint = {
        ...e,
        method: m,
        path,
        ...(op.summary !== undefined ? { summary: op.summary } : {}),
        ...(op.resource ? { resource: cleanName(op.resource) } : {}),
        ...(op.request ? { request: fields(spec, op.request, "request")! } : {}),
        ...(op.response ? { response: fields(spec, op.response, "response")! } : {}),
        ...(op.authRequired !== undefined ? { authRequired: op.authRequired } : {}),
        ...(op.roles ? { roles: roleIds(spec, op.roles)! } : {}),
        ...(op.tables ? { tables: tableIds(spec, op.tables)! } : {}),
      };
      return withBackend(spec, { ...b, endpoints: replaceById(b.endpoints, e.id, next) });
    }

    case "removeEndpoint": {
      const e = findEndpoint(b, op.endpoint);
      return withBackend(spec, { ...b, endpoints: removeById(b.endpoints, e.id) });
    }

    case "generateCrud": {
      const t = findTable(spec, op.table, "table");
      const roles = roleIds(spec, op.roles) ?? [];
      const actions = op.actions ? uniq(op.actions) : [...CRUD_ACTIONS];
      let next = b;
      let skipped = 0;
      for (const d of crudEndpoints(t, actions, op.basePath || "/api")) {
        const key = routeKey(d.method, d.path);
        if (next.endpoints.some((e) => routeKey(e.method, e.path) === key)) {
          skipped++;
          continue;
        }
        next = {
          ...next,
          endpoints: [...next.endpoints, { ...d, id: ctx.newId("end"), authRequired: true, roles }],
        };
      }
      for (const roleId of roles) {
        const prev = next.permissions.find((p) => p.roleId === roleId && p.resource === t.name)?.actions ?? [];
        next = setPermission(next, roleId, t.name, uniq([...prev, ...actions]));
      }
      if (skipped) warn(`Skipped ${skipped} endpoint${skipped === 1 ? "" : "s"} of ${t.name} that already exist.`);
      return withBackend(spec, next);
    }

    case "setPermission": {
      const role = findItem(spec.requirements.roles, op.role, "Role", "role");
      return withBackend(spec, setPermission(b, role.id, cleanName(op.resource), op.actions));
    }

    case "addJob": {
      assertFreeName(b.jobs, op.name, "Job");
      const job: Job = {
        id: ctx.newId("job"),
        name: cleanName(op.name),
        trigger: op.trigger,
        schedule: op.schedule ?? "",
        description: op.description ?? "",
        tables: tableIds(spec, op.tables) ?? [],
      };
      checkSchedule(job);
      return withBackend(spec, { ...b, jobs: [...b.jobs, job] });
    }

    case "updateJob": {
      const j = findItem(b.jobs, op.job, "Job", "job");
      if (op.name !== undefined) assertFreeName(b.jobs, op.name, "Job", "name", j.id);
      const next: Job = {
        ...j,
        ...(op.name !== undefined ? { name: cleanName(op.name) } : {}),
        ...(op.trigger ? { trigger: op.trigger } : {}),
        ...(op.schedule !== undefined ? { schedule: op.schedule } : {}),
        ...(op.description !== undefined ? { description: op.description } : {}),
        ...(op.tables ? { tables: tableIds(spec, op.tables)! } : {}),
      };
      checkSchedule(next);
      return withBackend(spec, { ...b, jobs: replaceById(b.jobs, j.id, next) });
    }

    case "removeJob": {
      const j = findItem(b.jobs, op.job, "Job", "job");
      return withBackend(spec, { ...b, jobs: removeById(b.jobs, j.id) });
    }

    case "addEnvVar": {
      if (!ENV_NAME.test(op.name)) invalid(`Env var names are UPPER_SNAKE_CASE, e.g. DATABASE_URL (got '${op.name}').`, "name");
      assertFreeName(b.envVars, op.name, "Env var");
      return withBackend(spec, {
        ...b,
        envVars: [
          ...b.envVars,
          { id: ctx.newId("env"), name: op.name, description: op.description ?? "", secret: op.secret ?? true },
        ],
      });
    }

    case "updateEnvVar": {
      const v = findItem(b.envVars, op.envVar, "Env var", "envVar");
      if (op.name !== undefined) {
        if (!ENV_NAME.test(op.name)) invalid(`Env var names are UPPER_SNAKE_CASE (got '${op.name}').`, "name");
        assertFreeName(b.envVars, op.name, "Env var", "name", v.id);
      }
      const next = {
        ...v,
        ...(op.name !== undefined ? { name: op.name } : {}),
        ...(op.description !== undefined ? { description: op.description } : {}),
        ...(op.secret !== undefined ? { secret: op.secret } : {}),
      };
      return withBackend(spec, { ...b, envVars: replaceById(b.envVars, v.id, next) });
    }

    case "removeEnvVar": {
      const v = findItem(b.envVars, op.envVar, "Env var", "envVar");
      return withBackend(spec, { ...b, envVars: removeById(b.envVars, v.id) });
    }
  }
}

/** A 5-field cron expression ("0 2 * * *"). */
export const CRON = /^(\S+\s+){4}\S+$/;

function checkSchedule(job: Job) {
  if (job.trigger === "schedule" && !CRON.test(job.schedule.trim()))
    invalid(`Scheduled job '${job.name}' needs a 5-field cron schedule, e.g. "0 2 * * *" (every night at 02:00).`, "schedule");
  if (job.trigger === "event" && !job.schedule.trim())
    invalid(`Event job '${job.name}' needs the event name in "schedule", e.g. "order.paid".`, "schedule");
}

export function applyBackendSection(
  spec: Spec,
  ops: readonly BackendOp[],
  indexOf: (i: number) => number,
  ctx: ModuleContext,
): SectionResult {
  const r = runModuleOps(spec, ops, (draft, op, warn) => step(draft, op, ctx, warn), indexOf);
  return { spec: r.section, errors: r.ok ? [] : r.errors, warnings: r.warnings };
}

export function describeBackendOp(op: BackendOp): string {
  switch (op.op) {
    case "setStack":
      return `Use ${op.stack}`;
    case "setAuth":
      return `Auth: ${[op.strategy, op.providers?.join(", ")].filter(Boolean).join(" with ")}`;
    case "addEndpoint":
      return `Add endpoint ${op.method} ${op.path}`;
    case "updateEndpoint":
      return `Update endpoint ${op.endpoint}`;
    case "removeEndpoint":
      return `Remove endpoint ${op.endpoint}`;
    case "generateCrud":
      return `Generate ${op.actions ? op.actions.join("/") : "CRUD"} endpoints for ${op.table}`;
    case "setPermission":
      return op.actions.length
        ? `Let ${op.role} ${op.actions.join(", ")} ${op.resource}`
        : `Remove ${op.role}'s access to ${op.resource}`;
    case "addJob":
      return `Add ${op.trigger} job ${op.name}${op.schedule ? ` (${op.schedule})` : ""}`;
    case "updateJob":
      return `Update job ${op.job}`;
    case "removeJob":
      return `Remove job ${op.job}`;
    case "addEnvVar":
      return `Add env var ${op.name}`;
    case "updateEnvVar":
      return `Update env var ${op.envVar}`;
    case "removeEnvVar":
      return `Remove env var ${op.envVar}`;
  }
}

export const backendOpTone = (op: BackendOp): "add" | "remove" | "change" =>
  op.op.startsWith("add") || op.op === "generateCrud" ? "add" : op.op.startsWith("remove") ? "remove" : "change";
