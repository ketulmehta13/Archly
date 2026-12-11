import { toast } from "sonner";
import type { SpecOp } from "@/core/ops/spec";
import { useWorkspace } from "@/stores/workspace";

/**
 * Runs a manual edit through the workspace store and reports problems.
 * Returns true when the edit was applied.
 */
export function runOps(ops: SpecOp[], label: string): boolean {
  if (ops.length === 0) return true;
  const result = useWorkspace.getState().dispatch(ops, label);
  if (!result.ok) {
    const [first, ...rest] = result.errors;
    toast.error(`Couldn't ${label.charAt(0).toLowerCase()}${label.slice(1)}`, {
      description: first ? first.message + (rest.length ? ` (+${rest.length} more)` : "") : undefined,
    });
    return false;
  }
  for (const w of result.warnings) toast.warning(w.message);
  return true;
}

/** Wraps a builder that may throw (e.g. no single-column PK) into a toast. */
export function tryRun(build: () => SpecOp[], label: string): boolean {
  try {
    return runOps(build(), label);
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e));
    return false;
  }
}
