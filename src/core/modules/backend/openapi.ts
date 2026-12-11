import type { Spec } from "../../spec/types";
import { pathParams } from "./ops";
import type { Endpoint, Field, FieldType } from "./schema";

/**
 * OpenAPI 3.1 document for the backend module. Deterministic: the same spec
 * always gives byte-identical output (stable key order, sorted paths).
 */

type JsonSchema = Record<string, unknown>;

const TYPE: Record<FieldType, JsonSchema> = {
  string: { type: "string" },
  number: { type: "number" },
  integer: { type: "integer" },
  boolean: { type: "boolean" },
  date: { type: "string", format: "date" },
  datetime: { type: "string", format: "date-time" },
  id: { type: "string", format: "uuid" },
  object: { type: "object" },
  file: { type: "string", format: "binary" },
};

function objectSchema(fields: Field[], forceList = false): JsonSchema {
  const listy = forceList || (fields.length > 0 && fields.every((f) => f.list));
  const properties = Object.fromEntries(fields.map((f) => [f.name, { ...TYPE[f.type] }]));
  const required = fields.filter((f) => f.required).map((f) => f.name);
  const item: JsonSchema = { type: "object", properties, ...(required.length ? { required } : {}) };
  return listy ? { type: "array", items: item } : item;
}

/** "/api/orders/:id" → "/api/orders/{id}" */
export const openApiPath = (path: string) => path.replace(/:([a-zA-Z_][a-zA-Z0-9_]*)/g, "{$1}");

const operationId = (e: Endpoint) =>
  `${e.method.toLowerCase()}${e.path
    .split("/")
    .filter(Boolean)
    .map((s) => (s.startsWith(":") ? `By${s.slice(1, 2).toUpperCase()}${s.slice(2)}` : s.charAt(0).toUpperCase() + s.slice(1)))
    .join("")
    .replace(/[^a-zA-Z0-9]/g, "")}`;

export function buildOpenApi(spec: Spec): Record<string, unknown> {
  const b = spec.backend;
  const r = spec.requirements;
  const roleName = (id: string) => r.roles.find((x) => x.id === id)?.name;
  const security =
    b.auth.strategy === "jwt"
      ? { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } }
      : b.auth.strategy === "oauth"
        ? { oauth: { type: "oauth2", flows: { authorizationCode: { authorizationUrl: "/auth/authorize", tokenUrl: "/auth/token", scopes: {} } } } }
        : { sessionCookie: { type: "apiKey", in: "cookie", name: "session" } };
  const schemeName = Object.keys(security)[0]!;

  const paths: Record<string, Record<string, unknown>> = {};
  const sorted = [...b.endpoints].sort((x, y) => x.path.localeCompare(y.path) || x.method.localeCompare(y.method));
  for (const e of sorted) {
    const path = openApiPath(e.path);
    const params = pathParams(e.path).map((name) => ({ name, in: "path", required: true, schema: { type: "string" } }));
    const queryLike = e.method === "GET" || e.method === "DELETE";
    const query = queryLike
      ? e.request.map((f) => ({ name: f.name, in: "query", required: f.required, schema: TYPE[f.type] }))
      : [];
    const roles = e.roles.map(roleName).filter(Boolean);
    const op: Record<string, unknown> = {
      operationId: operationId(e),
      summary: e.summary || `${e.method} ${e.path}`,
      tags: [e.resource],
      ...(roles.length ? { description: `Allowed roles: ${roles.join(", ")}.`, "x-roles": roles } : {}),
      ...(params.length || query.length ? { parameters: [...params, ...query] } : {}),
      ...(!queryLike && e.request.length
        ? { requestBody: { required: true, content: { "application/json": { schema: objectSchema(e.request) } } } }
        : {}),
      responses: {
        [e.method === "POST" ? "201" : e.method === "DELETE" ? "204" : "200"]: e.response.length
          ? { description: "OK", content: { "application/json": { schema: objectSchema(e.response) } } }
          : { description: "OK" },
        ...(e.authRequired ? { "401": { description: "Not signed in" } } : {}),
        ...(e.roles.length ? { "403": { description: "Role not allowed" } } : {}),
        ...(params.length ? { "404": { description: "Not found" } } : {}),
        ...(e.request.length ? { "422": { description: "Invalid input" } } : {}),
      },
      ...(e.authRequired ? { security: [{ [schemeName]: [] }] } : { security: [] }),
    };
    paths[path] = { ...paths[path], [e.method.toLowerCase()]: op };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: r.appName ? `${r.appName} API` : "API",
      version: "1.0.0",
      ...(r.pitch ? { description: r.pitch } : {}),
    },
    servers: [{ url: "http://localhost:3000" }],
    tags: [...new Set(sorted.map((e) => e.resource))].sort().map((name) => ({ name })),
    paths,
    components: { securitySchemes: security },
  };
}

export const openApiJson = (spec: Spec) => `${JSON.stringify(buildOpenApi(spec), null, 2)}\n`;

/** Minimal YAML emitter for the JSON subset OpenAPI uses (strings, numbers, booleans, arrays, objects). */
export function toYaml(value: unknown, indent = 0): string {
  const pad = "  ".repeat(indent);
  const scalar = (v: unknown) => {
    if (typeof v === "string")
      return /^[\w./{}-][\w ./{}:,()-]*$/.test(v) && !/^(true|false|null|yes|no|\d.*)$/i.test(v) && !v.includes(": ")
        ? v
        : JSON.stringify(v);
    return String(v);
  };
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return value
      .map((v) =>
        v !== null && typeof v === "object"
          ? `${pad}- ${toYaml(v, indent + 1).trimStart()}`
          : `${pad}- ${scalar(v)}`,
      )
      .join("\n");
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    return entries
      .map(([k, v]) => {
        // Numeric keys (HTTP status codes) are quoted so they stay strings.
        const key = /^[\w./-][\w./{}-]*$/.test(k) && !/^\d+$/.test(k) ? k : JSON.stringify(k);
        if (v !== null && typeof v === "object" && (Array.isArray(v) ? v.length : Object.keys(v).length))
          return `${pad}${key}:\n${toYaml(v, indent + 1)}`;
        return `${pad}${key}: ${v !== null && typeof v === "object" ? toYaml(v) : scalar(v)}`;
      })
      .join("\n");
  }
  return scalar(value);
}

export const openApiYaml = (spec: Spec) => `${toYaml(buildOpenApi(spec))}\n`;
