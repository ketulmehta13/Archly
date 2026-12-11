import { junctionInfo } from "../../schema/cardinality";
import { singularize } from "../../schema/naming";
import type { Spec } from "../../spec/types";
import type { TagTableOp } from "./ops";

/**
 * Suggests feature and role tags for tables from their names: a table is
 * linked to the features whose name or description mentions it ("orders" ↔
 * "Order History") and to the roles it is named after ("customers" ↔
 * "Customer"). Account tables (users, accounts, profiles) serve every role.
 * Only untagged tables get suggestions, so manual tags are never overwritten.
 */

const ACCOUNT_TABLES = new Set(["user", "account", "profile", "member"]);
const STOP = new Set(["id", "the", "and", "for", "with", "list", "data", "item", "info", "page", "view", "app"]);

const tokens = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .map(singularize);

export function suggestTableTags(spec: Spec): TagTableOp[] {
  const { features, roles } = spec.requirements;
  if (features.length === 0 && roles.length === 0) return [];
  const ops: TagTableOp[] = [];

  for (const table of spec.database.tables) {
    const current = spec.tableTags[table.id];
    if (current && (current.features.length || current.roles.length)) continue;
    // Junction tables follow their two sides; tagging them adds noise.
    if (junctionInfo(spec.database, table)) continue;
    const words = new Set(tokens(table.name));
    if (words.size === 0) continue;

    const matchedFeatures = features
      .filter((f) => tokens(`${f.name} ${f.description}`).some((w) => words.has(w)))
      .map((f) => f.name);
    const isAccount = [...words].some((w) => ACCOUNT_TABLES.has(w));
    const matchedRoles = isAccount
      ? roles.map((r) => r.name)
      : roles.filter((r) => tokens(r.name).some((w) => words.has(w))).map((r) => r.name);

    if (matchedFeatures.length || matchedRoles.length)
      ops.push({
        op: "tagTable",
        table: table.name,
        ...(matchedFeatures.length ? { features: matchedFeatures } : {}),
        ...(matchedRoles.length ? { roles: matchedRoles } : {}),
      });
  }
  return ops;
}
