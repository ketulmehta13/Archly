import type { Id } from "./types";

export type IdPrefix =
  | "tbl"
  | "col"
  | "rel"
  | "idx"
  | "enm"
  // module items: features, roles, stories, notes, endpoints, jobs, env vars,
  // pages, components, layouts, navigation links
  | "ftr"
  | "rol"
  | "sto"
  | "nte"
  | "end"
  | "job"
  | "env"
  | "pag"
  | "cmp"
  | "lay"
  | "lnk";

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
