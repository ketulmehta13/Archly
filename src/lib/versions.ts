import type { ModuleId } from "@/core/modules/common";
import type { SpecOp } from "@/core/ops/spec";
import type { Schema } from "@/core/schema/types";
import type { SpecExtras } from "@/core/spec/types";

/**
 * Versions are named, persistent checkpoints of the whole spec (unlike undo
 * history, which is in-memory and per session). Each stores the full snapshot
 * (the database schema plus every other section) and the ops that produced
 * it, so restores are exact and diffs / migrations between any two versions
 * are a pure function of the snapshots.
 */

export type VersionSource = "initial" | "ai" | "manual" | "restore" | "import";

export interface Version {
  n: number;
  label: string;
  source: VersionSource;
  createdAt: number;
  schema: Schema;
  /** Other spec sections; missing on versions saved before modules existed. */
  spec?: SpecExtras;
  /** Module the change was made in. */
  module?: ModuleId | "mixed" | null;
  ops: SpecOp[];
}

export const MAX_VERSIONS = 50;

export function initialVersion(schema: Schema, now = Date.now(), spec?: SpecExtras): Version {
  return { n: 1, label: "Starting point", source: "initial", createdAt: now, schema, ...(spec ? { spec } : {}), ops: [] };
}

/**
 * Appends a version unless the schema is unchanged since the latest one.
 * Keeps at most MAX_VERSIONS (oldest dropped; numbers keep increasing).
 */
export function appendVersion(
  versions: Version[],
  entry: {
    schema: Schema;
    spec?: SpecExtras;
    label: string;
    source: VersionSource;
    ops?: SpecOp[];
    module?: ModuleId | "mixed" | null;
  },
  now = Date.now(),
): Version[] {
  const latest = versions.at(-1);
  if (latest && latest.schema === entry.schema && latest.spec === entry.spec) return versions;
  const label = entry.label.trim().slice(0, 120) || `Version ${(latest?.n ?? 0) + 1}`;
  const next: Version = {
    n: (latest?.n ?? 0) + 1,
    label,
    source: entry.source,
    createdAt: now,
    schema: entry.schema,
    ...(entry.spec ? { spec: entry.spec } : {}),
    ...(entry.module ? { module: entry.module } : {}),
    ops: entry.ops ?? [],
  };
  return [...versions, next].slice(-MAX_VERSIONS);
}

/** Short relative time, e.g. "just now", "5m ago", "3h ago", "2d ago". */
export function timeAgo(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
