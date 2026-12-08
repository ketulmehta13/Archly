import type { Id } from "./types";

export type IdPrefix = "tbl" | "col" | "rel" | "idx" | "enm";

/** Source of new entity ids. Injected so `applyOps` stays pure and testable. */
export type IdGen = (prefix: IdPrefix) => Id;

/** Random ids for production use. Works in Node 20+ and browsers. */
export const randomIds: IdGen = (prefix) =>
  `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

/** Deterministic ids ("tbl_1", "col_2", ...) for tests and evals. */
export function sequentialIds(start = 1): IdGen {
  let n = start;
  return (prefix) => `${prefix}_${n++}`;
}
