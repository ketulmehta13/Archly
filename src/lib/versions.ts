import type { Op } from "@/core/ops/types";
import type { Schema } from "@/core/schema/types";

/**
 * Versions are named, persistent checkpoints of the schema (unlike undo
 * history, which is in-memory and per session). Each stores the full schema
 * snapshot plus the ops that produced it, so restores are exact and diffs /
 * migrations between any two versions are a pure function of the snapshots.
 */

export type VersionSource = "initial" | "ai" | "manual" | "restore" | "import";

export interface Version {
  n: number;
  label: string;
  source: VersionSource;
  createdAt: number;
  schema: Schema;
  ops: Op[];
}

export const MAX_VERSIONS = 50;

export function initialVersion(schema: Schema, now = Date.now()): Version {
  return { n: 1, label: "Starting point", source: "initial", createdAt: now, schema, ops: [] };
}

/**
 * Appends a version unless the schema is unchanged since the latest one.
 * Keeps at most MAX_VERSIONS (oldest dropped; numbers keep increasing).
 */
export function appendVersion(
  versions: Version[],
  entry: { schema: Schema; label: string; source: VersionSource; ops?: Op[] },
  now = Date.now(),
): Version[] {
  const latest = versions.at(-1);
  if (latest && latest.schema === entry.schema) return versions;
  const label = entry.label.trim().slice(0, 120) || `Version ${(latest?.n ?? 0) + 1}`;
  const next: Version = {
    n: (latest?.n ?? 0) + 1,
    label,
    source: entry.source,
    createdAt: now,
    schema: entry.schema,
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
