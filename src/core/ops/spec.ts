import { z } from "zod";
import { defaultContext, MODULE_IDS, MODULE_LABEL } from "../modules/common";
import type { ModuleContext, ModuleId } from "../modules/common";
import { applyDatabaseSection, DATABASE_OP_KINDS, databaseOpSchema, isSchemaOp } from "../modules/database/ops";
import type { DatabaseOp, SectionResult } from "../modules/database/ops";
import {
  applyRequirementsSection,
  describeRequirementsOp,
  REQUIREMENTS_OP_KINDS,
  requirementsOpSchema,
  requirementsOpTone,
} from "../modules/requirements/ops";
import type { RequirementsOp } from "../modules/requirements/ops";
import {
  applyBackendSection,
  BACKEND_OP_KINDS,
  backendOpSchema,
  backendOpTone,
  describeBackendOp,
} from "../modules/backend/ops";
import type { BackendOp } from "../modules/backend/ops";
import {
  applyFrontendSection,
  describeFrontendOp,
  FRONTEND_OP_KINDS,
  frontendOpSchema,
  frontendOpTone,
} from "../modules/frontend/ops";
import type { FrontendOp } from "../modules/frontend/ops";
import { applyDesignSection, DESIGN_OP_KINDS, designOpSchema, designOpTone, describeDesignOp } from "../modules/design/ops";
import type { DesignOp } from "../modules/design/ops";
import type { Spec } from "../spec/types";
import { describeOp, opTone } from "./describe";
import type { OpError, OpWarning } from "./issues";
import { MAX_OPS_PER_BATCH } from "./types";

/**
 * applySpecOps(spec, ops) → spec
 *
 * The one entry point for every change to a project, manual or AI. Each op
 * belongs to exactly one module (op names are unique across modules); the
 * batch is split by module and each part goes to that module's reducer, in a
 * fixed order (requirements → database → backend → frontend → design) so later
 * modules can refer to items created earlier in the same batch. Errors keep the
 * op's index in the submitted batch.
 *
 * Pure: never mutates its input. Untouched sections keep reference identity.
 */

interface ModuleDef {
  id: ModuleId;
  kinds: readonly string[];
  schema: z.ZodType;
  apply: (spec: Spec, ops: never[], indexOf: (i: number) => number, ctx: ModuleContext) => SectionResult;
  /** One-line, human-readable summary of an op (chat, review card, history). */
  describe: (op: never) => string;
  tone: (op: never) => OpTone;
}

export type OpTone = "add" | "remove" | "change";

/** Registered module reducers. A module without an entry accepts no ops yet. */
const MODULE_DEFS: Partial<Record<ModuleId, ModuleDef>> = {
  requirements: {
    id: "requirements",
    kinds: REQUIREMENTS_OP_KINDS,
    schema: requirementsOpSchema,
    apply: (spec, ops, indexOf, ctx) => applyRequirementsSection(spec, ops as RequirementsOp[], indexOf, ctx),
    describe: describeRequirementsOp,
    tone: requirementsOpTone,
  },
  database: {
    id: "database",
    kinds: DATABASE_OP_KINDS,
    schema: databaseOpSchema,
    apply: (spec, ops, indexOf, ctx) => applyDatabaseSection(spec, ops as DatabaseOp[], indexOf, ctx),
    describe: (op: DatabaseOp) =>
      isSchemaOp(op)
        ? describeOp(op)
        : `Link table ${op.table} to ${[
            op.features ? `features: ${op.features.join(", ") || "none"}` : "",
            op.roles ? `roles: ${op.roles.join(", ") || "none"}` : "",
          ]
            .filter(Boolean)
            .join("; ")}`,
    tone: (op: DatabaseOp) => (isSchemaOp(op) ? opTone(op) : "change"),
  },
  backend: {
    id: "backend",
    kinds: BACKEND_OP_KINDS,
    schema: backendOpSchema,
    apply: (spec, ops, indexOf, ctx) => applyBackendSection(spec, ops as BackendOp[], indexOf, ctx),
    describe: describeBackendOp,
    tone: backendOpTone,
  },
  frontend: {
    id: "frontend",
    kinds: FRONTEND_OP_KINDS,
    schema: frontendOpSchema,
    apply: (spec, ops, indexOf, ctx) => applyFrontendSection(spec, ops as FrontendOp[], indexOf, ctx),
    describe: describeFrontendOp,
    tone: frontendOpTone,
  },
  design: {
    id: "design",
    kinds: DESIGN_OP_KINDS,
    schema: designOpSchema,
    apply: (spec, ops, indexOf, ctx) => applyDesignSection(spec, ops as DesignOp[], indexOf, ctx),
    describe: describeDesignOp,
    tone: designOpTone,
  },
};

export const APPLY_ORDER: readonly ModuleId[] = MODULE_IDS;

/** Every op the spec understands. */
export type SpecOp = RequirementsOp | DatabaseOp | BackendOp | FrontendOp | DesignOp;

export const specOpSchema = z.union(
  Object.values(MODULE_DEFS).map((d) => d.schema) as unknown as [z.ZodType<SpecOp>, ...z.ZodType<SpecOp>[]],
) as unknown as z.ZodType<SpecOp>;
export const specOpsSchema = z.array(specOpSchema).max(MAX_OPS_PER_BATCH);

const KIND_MODULE = new Map<string, ModuleId>(
  Object.values(MODULE_DEFS).flatMap((d) => d.kinds.map((k) => [k, d.id] as const)),
);

/** The module an op belongs to, or null for an unknown op name. */
export function moduleOfOp(op: { op: string } | string): ModuleId | null {
  return KIND_MODULE.get(typeof op === "string" ? op : op.op) ?? null;
}

/** Op names a module accepts. */
export const opKindsOf = (module: ModuleId): readonly string[] => MODULE_DEFS[module]?.kinds ?? [];

/** Modules that have a reducer. */
export const enabledModules = (): ModuleId[] => APPLY_ORDER.filter((m) => MODULE_DEFS[m]);

export type ParsedOps = { ok: true; ops: SpecOp[] } | { ok: false; errors: OpError[] };

/**
 * Validates the shape of a batch. With `allowed`, ops of any other module are
 * rejected as OUT_OF_SCOPE: this is how each module's AI is kept to its own
 * module on the server.
 */
export function parseSpecOps(input: unknown, allowed?: readonly ModuleId[]): ParsedOps {
  if (!Array.isArray(input))
    return { ok: false, errors: [{ opIndex: -1, path: "ops", code: "INVALID_SHAPE", message: "ops must be an array." }] };
  if (input.length > MAX_OPS_PER_BATCH)
    return {
      ok: false,
      errors: [
        { opIndex: -1, path: "ops", code: "INVALID_SHAPE", message: `At most ${MAX_OPS_PER_BATCH} ops per batch.` },
      ],
    };
  const allowedKinds = (allowed ?? enabledModules()).flatMap((m) => opKindsOf(m));
  const errors: OpError[] = [];
  const ops: SpecOp[] = [];
  input.forEach((raw, i) => {
    const kind = (raw as { op?: unknown } | null)?.op;
    const module = typeof kind === "string" ? moduleOfOp(kind) : null;
    if (!module) {
      errors.push({
        opIndex: i,
        path: `ops[${i}].op`,
        code: "INVALID_SHAPE",
        message: `Unknown op ${JSON.stringify(kind)}. Allowed: ${allowedKinds.join(", ")}.`,
      });
      return;
    }
    if (allowed && !allowed.includes(module)) {
      errors.push({
        opIndex: i,
        path: `ops[${i}].op`,
        code: "OUT_OF_SCOPE",
        message: `'${String(kind)}' is a ${MODULE_LABEL[module]} op, but this request may only change ${allowed
          .map((m) => MODULE_LABEL[m])
          .join(" / ")}. Allowed ops: ${allowedKinds.join(", ")}.`,
      });
      return;
    }
    const r = MODULE_DEFS[module]!.schema.safeParse(raw);
    if (!r.success) {
      for (const issue of r.error.issues.slice(0, 5))
        errors.push({
          opIndex: i,
          path: `ops[${i}]${issue.path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("")}`,
          code: "INVALID_SHAPE",
          message: issue.message,
        });
      return;
    }
    ops.push(r.data as SpecOp);
  });
  return errors.length ? { ok: false, errors } : { ok: true, ops };
}

export type SpecApplyResult =
  | { ok: true; spec: Spec; warnings: OpWarning[]; modules: ModuleId[] }
  | { ok: false; spec: Spec; errors: OpError[]; warnings: OpWarning[]; modules: ModuleId[] };

export function applySpecOps(spec: Spec, ops: readonly SpecOp[], ctx: ModuleContext = defaultContext()): SpecApplyResult {
  const groups = new Map<ModuleId, number[]>();
  const errors: OpError[] = [];
  ops.forEach((op, i) => {
    const m = moduleOfOp(op);
    if (!m) {
      errors.push({ opIndex: i, path: `ops[${i}].op`, code: "INVALID_SHAPE", message: `Unknown op '${op.op}'.` });
      return;
    }
    groups.set(m, [...(groups.get(m) ?? []), i]);
  });

  let next = spec;
  const warnings: OpWarning[] = [];
  const modules: ModuleId[] = [];
  for (const m of APPLY_ORDER) {
    const idx = groups.get(m);
    if (!idx) continue;
    modules.push(m);
    const r = MODULE_DEFS[m]!.apply(next, idx.map((i) => ops[i]!) as never[], (i) => idx[i]!, ctx);
    next = r.spec;
    errors.push(...r.errors);
    warnings.push(...r.warnings);
  }
  errors.sort((a, b) => a.opIndex - b.opIndex);
  warnings.sort((a, b) => a.opIndex - b.opIndex);
  return errors.length
    ? { ok: false, spec: next, errors, warnings, modules }
    : { ok: true, spec: next, warnings, modules };
}

export function describeSpecOp(op: SpecOp): string {
  const m = moduleOfOp(op);
  return m ? MODULE_DEFS[m]!.describe(op as never) : op.op;
}

export function specOpTone(op: SpecOp): OpTone {
  const m = moduleOfOp(op);
  return m ? MODULE_DEFS[m]!.tone(op as never) : "change";
}

/** The single module a batch changes, or "mixed" (used to label versions). */
export function batchModule(ops: readonly SpecOp[]): ModuleId | "mixed" | null {
  const mods = new Set(ops.map((o) => moduleOfOp(o)).filter((m): m is ModuleId => m !== null));
  if (mods.size === 0) return null;
  return mods.size === 1 ? [...mods][0]! : "mixed";
}
