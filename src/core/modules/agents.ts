import type { Spec } from "../spec/types";
import { BACKEND_EXAMPLE, BACKEND_OP_REFERENCE, BACKEND_ROLE, backendContext } from "./backend/prompt";
import type { ModuleId } from "./common";
import { DESIGN_EXAMPLE, DESIGN_OP_REFERENCE, DESIGN_ROLE, designContext } from "./design/prompt";
import { FRONTEND_EXAMPLE, FRONTEND_OP_REFERENCE, FRONTEND_ROLE, frontendContext } from "./frontend/prompt";
import { REQUIREMENTS_EXAMPLE, REQUIREMENTS_OP_REFERENCE, REQUIREMENTS_ROLE, requirementsContext } from "./requirements/prompt";

/**
 * The scoped AI agent of each non-database module: who it is, the ops it may
 * use, a worked example, and the slice of the spec it reads. The server only
 * accepts ops of the agent's own module (parseSpecOps with `allowed`), so an
 * agent can read other sections for context but never change them.
 *
 * The database agent keeps its own dedicated prompt (server/ai/prompt.ts).
 */

export interface ModuleAgent {
  role: string;
  reference: string;
  example: string;
  /** The state the agent edits plus read-only context from other modules. */
  context: (spec: Spec) => string;
}

export const MODULE_AGENTS: Partial<Record<ModuleId, ModuleAgent>> = {
  requirements: {
    role: REQUIREMENTS_ROLE,
    reference: REQUIREMENTS_OP_REFERENCE,
    example: REQUIREMENTS_EXAMPLE,
    context: requirementsContext,
  },
  backend: {
    role: BACKEND_ROLE,
    reference: BACKEND_OP_REFERENCE,
    example: BACKEND_EXAMPLE,
    context: backendContext,
  },
  frontend: {
    role: FRONTEND_ROLE,
    reference: FRONTEND_OP_REFERENCE,
    example: FRONTEND_EXAMPLE,
    context: frontendContext,
  },
  design: {
    role: DESIGN_ROLE,
    reference: DESIGN_OP_REFERENCE,
    example: DESIGN_EXAMPLE,
    context: designContext,
  },
};

/** Modules that have a scoped agent of their own (database uses the schema drafter). */
export const hasModuleAgent = (m: ModuleId): boolean => m === "database" || m in MODULE_AGENTS;
