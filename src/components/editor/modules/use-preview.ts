"use client";

import { useMemo } from "react";
import { applySpecOps } from "@/core/ops/spec";
import { joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { selectedOps, useChat } from "@/stores/chat";
import { useWorkspace } from "@/stores/workspace";

export type ItemChange = "added" | "modified" | "removed";

export interface ModulePreview {
  /** The spec to show: the draft under review applied on top, or the current spec. */
  spec: Spec;
  /** The current (applied) spec. */
  current: Spec;
  previewing: boolean;
  /** Read-only: a workspace viewer, or a draft preview. */
  readOnly: boolean;
}

/** Current spec, or the reviewed draft applied on top of it (never stored). */
export function useModulePreview(): ModulePreview {
  const schema = useWorkspace((s) => s.schema);
  const extras = useWorkspace((s) => s.extras);
  const viewer = useWorkspace((s) => s.role === "viewer");
  const reviewing = useChat((s) => s.reviewing);
  const excluded = useChat((s) => s.excluded);
  const draft = useChat((s) => s.messages.find((m) => m.id === s.reviewing)?.draft);

  return useMemo(() => {
    const current = joinSpec(schema, extras);
    if (!reviewing || !draft) return { spec: current, current, previewing: false, readOnly: viewer };
    const r = applySpecOps(current, selectedOps(draft, excluded));
    return r.ok
      ? { spec: r.spec, current, previewing: true, readOnly: true }
      : { spec: current, current, previewing: false, readOnly: viewer };
  }, [schema, extras, viewer, reviewing, draft, excluded]);
}

/** How an item differs between the current spec and the preview (by id and identity). */
export function changeOf<T extends { id: string }>(
  before: readonly T[],
  item: T,
  previewing: boolean,
): ItemChange | undefined {
  if (!previewing) return undefined;
  const prev = before.find((b) => b.id === item.id);
  if (!prev) return "added";
  return prev === item ? undefined : "modified";
}

/** Items the preview removes, to show struck through. */
export function removedItems<T extends { id: string }>(before: readonly T[], after: readonly T[], previewing: boolean): T[] {
  if (!previewing) return [];
  const ids = new Set(after.map((a) => a.id));
  return before.filter((b) => !ids.has(b.id));
}

export const CHANGE_CLASS: Record<ItemChange, string> = {
  added: "border-l-2 border-l-added bg-added/5",
  modified: "border-l-2 border-l-modified bg-modified/5",
  removed: "border-l-2 border-l-removed bg-removed/5 line-through opacity-60",
};
