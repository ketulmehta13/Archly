import { z } from "zod";
import { idString } from "../common";

/**
 * Backend: the API the app exposes. Endpoints and jobs reference database
 * tables (and request/response fields may reference columns) by stable id, so
 * renaming a table never breaks them; a deleted table leaves a dangling id that
 * the consistency engine reports with a one-click fix.
 */

export const STACKS = ["nextjs", "express", "nestjs", "django"] as const;
export type Stack = (typeof STACKS)[number];
export const STACK_LABEL: Record<Stack, string> = {
  nextjs: "Next.js route handlers",
  express: "Express",
  nestjs: "NestJS",
  django: "Django",
};

export const AUTH_STRATEGIES = ["session", "jwt", "oauth"] as const;
export type AuthStrategy = (typeof AUTH_STRATEGIES)[number];
export const AUTH_LABEL: Record<AuthStrategy, string> = {
  session: "Session cookie",
  jwt: "JWT bearer token",
  oauth: "OAuth providers",
};

export const OAUTH_PROVIDERS = ["google", "github", "microsoft", "apple", "facebook"] as const;

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const CRUD_ACTIONS = ["create", "read", "update", "delete"] as const;
export type CrudAction = (typeof CRUD_ACTIONS)[number];

export const FIELD_TYPES = ["string", "number", "integer", "boolean", "date", "datetime", "id", "object", "file"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const JOB_TRIGGERS = ["schedule", "event", "manual"] as const;
export type JobTrigger = (typeof JOB_TRIGGERS)[number];

const name = z.string().min(1).max(120);

export const fieldSchema = z.strictObject({
  name: z.string().min(1).max(80),
  type: z.enum(FIELD_TYPES),
  required: z.boolean(),
  list: z.boolean(),
  /** Column the field maps to, when it comes straight from the database. */
  source: z.strictObject({ tableId: idString, columnId: idString }).nullable(),
});

export const endpointSchema = z.strictObject({
  id: idString,
  method: z.enum(HTTP_METHODS),
  path: z.string().min(1).max(200),
  summary: z.string().max(300),
  /** Grouping key in the endpoint list and the permission matrix, e.g. "orders". */
  resource: z.string().min(1).max(80),
  request: z.array(fieldSchema).max(60),
  response: z.array(fieldSchema).max(60),
  authRequired: z.boolean(),
  /** Requirement role ids allowed to call it; empty = any signed-in user (or anyone, if public). */
  roles: z.array(idString).max(50),
  /** Database table ids it reads or writes. */
  tables: z.array(idString).max(50),
});

export const permissionSchema = z.strictObject({
  roleId: idString,
  resource: z.string().min(1).max(80),
  actions: z.array(z.enum(CRUD_ACTIONS)).max(4),
});

export const jobSchema = z.strictObject({
  id: idString,
  name,
  trigger: z.enum(JOB_TRIGGERS),
  /** Cron expression for scheduled jobs, event name for event jobs. */
  schedule: z.string().max(120),
  description: z.string().max(1000),
  tables: z.array(idString).max(50),
});

export const envVarSchema = z.strictObject({
  id: idString,
  name: z.string().min(1).max(80),
  description: z.string().max(300),
  secret: z.boolean(),
});

export const backendSchema = z.strictObject({
  stack: z.enum(STACKS),
  auth: z.strictObject({
    strategy: z.enum(AUTH_STRATEGIES),
    providers: z.array(z.enum(OAUTH_PROVIDERS)).max(OAUTH_PROVIDERS.length),
  }),
  permissions: z.array(permissionSchema).max(2000),
  endpoints: z.array(endpointSchema).max(500),
  jobs: z.array(jobSchema).max(100),
  envVars: z.array(envVarSchema).max(100),
});

export type Field = z.infer<typeof fieldSchema>;
export type Endpoint = z.infer<typeof endpointSchema>;
export type Permission = z.infer<typeof permissionSchema>;
export type Job = z.infer<typeof jobSchema>;
export type EnvVar = z.infer<typeof envVarSchema>;
export type Backend = z.infer<typeof backendSchema>;

export function emptyBackend(): Backend {
  return {
    stack: "nextjs",
    auth: { strategy: "session", providers: [] },
    permissions: [],
    endpoints: [],
    jobs: [],
    envVars: [],
  };
}

/** "GET /api/orders/:id" */
export const endpointLabel = (e: Pick<Endpoint, "method" | "path">) => `${e.method} ${e.path}`;
