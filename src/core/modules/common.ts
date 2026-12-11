import { z } from "zod";
import { randomIds } from "../schema/ids";
import type { IdGen } from "../schema/ids";
import { OpFailure } from "../ops/issues";
import type { OpError, OpWarning } from "../ops/issues";

/**
 * Shared plumbing for the non-database modules (requirements, backend,
 * frontend, design). Each module is a pure reducer over its section of the
 * spec: ops refer to items by NAME (as database ops do, because models are far
 * more reliable with names than ids) and the reducer resolves them to stable
 * ids. A failing op is skipped and the rest still run, so the model gets every
 * error in one round trip.
 */

export const MODULE_IDS = ["requirements", "database", "backend", "frontend", "design"] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

export const MODULE_LABEL: Record<ModuleId, string> = {
  requirements: "Requirements",
  database: "Database",
  backend: "Backend",
  frontend: "Frontend",
  design: "Design",
};

export const nameInput = z.string().trim().min(1).max(120);
export const textInput = z.string().max(2000);
export const idString = z.string().min(1).max(64);

export interface ModuleContext {
  newId: IdGen;
}

export const defaultContext = (): ModuleContext => ({ newId: randomIds });

export type ModuleApplyResult<S> =
  | { ok: true; section: S; warnings: OpWarning[] }
  | { ok: false; section: S; errors: OpError[]; warnings: OpWarning[] };

/** Case- and space-insensitive name match. */
export const sameItemName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/** Collapses whitespace in a display name. */
export const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

/** Finds an item by id or name; throws an actionable error otherwise. */
export function findItem<T extends { id: string; name: string }>(
  items: readonly T[],
  ref: string,
  what: string,
  field = "",
): T {
  const hit = items.find((i) => i.id === ref) ?? items.find((i) => sameItemName(i.name, ref));
  if (hit) return hit;
  const known = items
    .slice(0, 30)
    .map((i) => `'${i.name}'`)
    .join(", ");
  throw new OpFailure(
    "ITEM_NOT_FOUND",
    `${what} '${ref}' does not exist.${known ? ` Existing: ${known}.` : ` There are none yet.`}`,
    field,
  );
}

export function assertFreeName(
  items: readonly { id: string; name: string }[],
  name: string,
  what: string,
  field = "name",
  except?: string,
) {
  if (items.some((i) => i.id !== except && sameItemName(i.name, name)))
    throw new OpFailure("DUPLICATE_ITEM", `A ${what.toLowerCase()} named '${cleanName(name)}' already exists.`, field);
}

/**
 * Runs `step` for each op on a working copy. Errors are collected per op
 * (path "ops[i]..."), so one bad op never hides the others. `indexOf` maps a
 * position in `ops` back to the index in the batch the caller submitted.
 */
export function runModuleOps<S, O>(
  section: S,
  ops: readonly O[],
  step: (draft: S, op: O, warn: (message: string) => void) => S,
  indexOf: (i: number) => number = (i) => i,
): ModuleApplyResult<S> {
  let current = section;
  const errors: OpError[] = [];
  const warnings: OpWarning[] = [];
  ops.forEach((op, i) => {
    const index = indexOf(i);
    try {
      current = step(current, op, (message) =>
        warnings.push({ opIndex: index, path: `ops[${index}]`, code: "MODULE_NOTE", message }),
      );
    } catch (e) {
      if (!(e instanceof OpFailure)) throw e;
      errors.push({
        opIndex: index,
        path: `ops[${index}]${e.subPath ? `.${e.subPath}` : ""}`,
        code: e.code,
        message: e.message,
      });
    }
  });
  return errors.length ? { ok: false, section: current, errors, warnings } : { ok: true, section: current, warnings };
}

/** Replaces the item with `id` (other items keep their identity). */
export const replaceById = <T extends { id: string }>(items: readonly T[], id: string, next: T): T[] =>
  items.map((i) => (i.id === id ? next : i));

export const removeById = <T extends { id: string }>(items: readonly T[], id: string): T[] =>
  items.filter((i) => i.id !== id);

/** Keeps the first occurrence of each value, in order. */
export const uniq = <T>(values: readonly T[]): T[] => [...new Set(values)];

/** Throws a validation failure for a field. */
export function invalid(message: string, field = ""): never {
  throw new OpFailure("INVALID_VALUE", message, field);
}
