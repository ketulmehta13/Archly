import type { SpecIssue } from "../spec/issues";
import { sortIssues } from "../spec/issues";
import type { Spec } from "../spec/types";
import type { ModuleId } from "./common";
import { validateBackend } from "./backend/validate";
import { validateDesign } from "./design/validate";
import { validateFrontend } from "./frontend/validate";
import { validateRequirements } from "./requirements/validate";

/**
 * The validator of each module, over the whole spec (a module may check its
 * references into other sections). The database keeps its own linter
 * (core/lint), shown in the Lint tab.
 */
const VALIDATORS: Partial<Record<ModuleId, (spec: Spec) => SpecIssue[]>> = {
  requirements: (spec) => validateRequirements(spec.requirements),
  backend: validateBackend,
  frontend: validateFrontend,
  design: validateDesign,
};

export function validateModule(module: ModuleId, spec: Spec): SpecIssue[] {
  return sortIssues(VALIDATORS[module]?.(spec) ?? []);
}
