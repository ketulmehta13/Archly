"use client";

import { useMemo } from "react";
import { specHealth } from "@/core/spec/consistency";
import type { Health } from "@/core/spec/consistency";
import { joinSpec } from "@/core/spec/types";
import { useWorkspace } from "@/stores/workspace";

/**
 * The project's health (all issues, per-module scores), recomputed when the
 * spec changes. Shared by the module stepper, the Health pill and panel and
 * the Export step, so every place shows the same numbers.
 */
export function useHealth(): Health {
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  return useMemo(() => specHealth(joinSpec(schema, extras)), [schema, extras]);
}

export { scoreTone } from "@/components/ui/score-ring";
