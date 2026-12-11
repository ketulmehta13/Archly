import { z } from "zod";
import type { Spec } from "../../spec/types";
import {
  assertFreeName,
  cleanName,
  findItem,
  invalid,
  nameInput,
  removeById,
  replaceById,
  runModuleOps,
  sameItemName,
  textInput,
} from "../common";
import type { ModuleContext } from "../common";
import type { SectionResult } from "../database/ops";
import { COMPLEXITIES, NOTE_CATEGORIES, PRIORITIES } from "./schema";
import type { Feature, Requirements, Role, Story } from "./schema";

/**
 * Requirements ops. Features and roles are referenced by name (or id);
 * stories and notes have no name, so they are referenced by id. Removing a
 * role or feature also removes every reference to it elsewhere in the spec
 * (table tags, endpoint roles, permissions, page roles), so the spec never
 * points at something that no longer exists.
 */

const priority = z.enum(PRIORITIES);
const complexity = z.enum(COMPLEXITIES);
const want = z.string().trim().min(1).max(500);
const soThat = z.string().trim().max(500);

export const requirementsOpSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("setAppInfo"),
    appName: z.string().trim().max(120).optional(),
    pitch: z.string().trim().max(300).optional(),
  }),
  z.strictObject({
    op: z.literal("addFeature"),
    name: nameInput,
    description: textInput.optional(),
    priority: priority.optional(),
    complexity: complexity.optional(),
  }),
  z.strictObject({
    op: z.literal("updateFeature"),
    feature: nameInput,
    name: nameInput.optional(),
    description: textInput.optional(),
    priority: priority.optional(),
    complexity: complexity.optional(),
  }),
  z.strictObject({ op: z.literal("removeFeature"), feature: nameInput }),
  z.strictObject({ op: z.literal("addRole"), name: nameInput, description: textInput.optional() }),
  z.strictObject({
    op: z.literal("updateRole"),
    role: nameInput,
    name: nameInput.optional(),
    description: textInput.optional(),
  }),
  z.strictObject({ op: z.literal("removeRole"), role: nameInput }),
  z.strictObject({
    op: z.literal("addStory"),
    role: nameInput,
    want,
    soThat: soThat.optional(),
    /** Feature name; omit or null for a story not tied to a feature. */
    feature: nameInput.nullable().optional(),
  }),
  z.strictObject({
    op: z.literal("updateStory"),
    story: nameInput,
    role: nameInput.optional(),
    want: want.optional(),
    soThat: soThat.optional(),
    feature: nameInput.nullable().optional(),
  }),
  z.strictObject({ op: z.literal("removeStory"), story: nameInput }),
  z.strictObject({
    op: z.literal("addNote"),
    category: z.enum(NOTE_CATEGORIES),
    text: z.string().trim().min(1).max(1000),
  }),
  z.strictObject({ op: z.literal("removeNote"), note: nameInput }),
]);

export type RequirementsOp = z.infer<typeof requirementsOpSchema>;
export const REQUIREMENTS_OP_KINDS: readonly string[] = requirementsOpSchema.options.map((o) => o.shape.op.value);

/** A story by id, or by its exact "want" text. */
function findStory(r: Requirements, ref: string): Story {
  const hit = r.stories.find((s) => s.id === ref) ?? r.stories.find((s) => sameItemName(s.want, ref));
  if (hit) return hit;
  invalid(
    `Story '${ref}' does not exist. Refer to a story by its id${r.stories.length ? ` (e.g. '${r.stories[0]!.id}')` : ""}.`,
    "story",
  );
}

const withReq = (spec: Spec, requirements: Requirements): Spec => ({ ...spec, requirements });

/** Maps every table's tags and drops entries left empty (same rule as tagTable). */
function mapTags(spec: Spec, fn: (tags: Spec["tableTags"][string]) => Spec["tableTags"][string]): Spec["tableTags"] {
  const out: Spec["tableTags"] = {};
  for (const [table, tags] of Object.entries(spec.tableTags)) {
    const next = fn(tags);
    if (next.features.length || next.roles.length) out[table] = next;
  }
  return out;
}

/** Removes every reference to a role across the spec. */
export function dropRoleRefs(spec: Spec, roleId: string): Spec {
  const tableTags = mapTags(spec, (tags) => ({ ...tags, roles: tags.roles.filter((r) => r !== roleId) }));
  const backend = {
    ...spec.backend,
    endpoints: spec.backend.endpoints.map((e) =>
      e.roles.includes(roleId) ? { ...e, roles: e.roles.filter((r) => r !== roleId) } : e,
    ),
    permissions: spec.backend.permissions.filter((p) => p.roleId !== roleId),
  };
  const frontend = {
    ...spec.frontend,
    pages: spec.frontend.pages.map((p) =>
      p.roles.includes(roleId) ? { ...p, roles: p.roles.filter((r) => r !== roleId) } : p,
    ),
  };
  return { ...spec, tableTags, backend, frontend };
}

/** Removes every reference to a feature across the spec. */
export function dropFeatureRefs(spec: Spec, featureId: string): Spec {
  const tableTags = mapTags(spec, (tags) => ({ ...tags, features: tags.features.filter((f) => f !== featureId) }));
  return { ...spec, tableTags };
}

function step(spec: Spec, op: RequirementsOp, ctx: ModuleContext, warn: (m: string) => void): Spec {
  const r = spec.requirements;
  switch (op.op) {
    case "setAppInfo":
      if (op.appName === undefined && op.pitch === undefined) invalid("Give appName and/or pitch.");
      return withReq(spec, {
        ...r,
        ...(op.appName !== undefined ? { appName: cleanName(op.appName) } : {}),
        ...(op.pitch !== undefined ? { pitch: op.pitch } : {}),
      });

    case "addFeature": {
      assertFreeName(r.features, op.name, "Feature");
      const feature: Feature = {
        id: ctx.newId("ftr"),
        name: cleanName(op.name),
        description: op.description ?? "",
        priority: op.priority ?? "mvp",
        complexity: op.complexity ?? "medium",
      };
      return withReq(spec, { ...r, features: [...r.features, feature] });
    }

    case "updateFeature": {
      const f = findItem(r.features, op.feature, "Feature", "feature");
      if (op.name !== undefined) assertFreeName(r.features, op.name, "Feature", "name", f.id);
      const next: Feature = {
        ...f,
        ...(op.name !== undefined ? { name: cleanName(op.name) } : {}),
        ...(op.description !== undefined ? { description: op.description } : {}),
        ...(op.priority ? { priority: op.priority } : {}),
        ...(op.complexity ? { complexity: op.complexity } : {}),
      };
      return withReq(spec, { ...r, features: replaceById(r.features, f.id, next) });
    }

    case "removeFeature": {
      const f = findItem(r.features, op.feature, "Feature", "feature");
      const linked = r.stories.filter((s) => s.featureId === f.id).length;
      if (linked) warn(`${linked} stor${linked === 1 ? "y is" : "ies are"} no longer linked to a feature.`);
      const next = withReq(spec, {
        ...r,
        features: removeById(r.features, f.id),
        stories: r.stories.map((s) => (s.featureId === f.id ? { ...s, featureId: null } : s)),
      });
      return dropFeatureRefs(next, f.id);
    }

    case "addRole": {
      assertFreeName(r.roles, op.name, "Role");
      const role: Role = { id: ctx.newId("rol"), name: cleanName(op.name), description: op.description ?? "" };
      return withReq(spec, { ...r, roles: [...r.roles, role] });
    }

    case "updateRole": {
      const role = findItem(r.roles, op.role, "Role", "role");
      if (op.name !== undefined) assertFreeName(r.roles, op.name, "Role", "name", role.id);
      const next: Role = {
        ...role,
        ...(op.name !== undefined ? { name: cleanName(op.name) } : {}),
        ...(op.description !== undefined ? { description: op.description } : {}),
      };
      return withReq(spec, { ...r, roles: replaceById(r.roles, role.id, next) });
    }

    case "removeRole": {
      const role = findItem(r.roles, op.role, "Role", "role");
      const stories = r.stories.filter((s) => s.roleId === role.id).length;
      if (stories) warn(`Removed ${stories} stor${stories === 1 ? "y" : "ies"} of role '${role.name}'.`);
      const next = withReq(spec, {
        ...r,
        roles: removeById(r.roles, role.id),
        stories: r.stories.filter((s) => s.roleId !== role.id),
      });
      return dropRoleRefs(next, role.id);
    }

    case "addStory": {
      const role = findItem(r.roles, op.role, "Role", "role");
      const feature = op.feature ? findItem(r.features, op.feature, "Feature", "feature") : null;
      if (r.stories.some((s) => s.roleId === role.id && sameItemName(s.want, op.want)))
        invalid(`Role '${role.name}' already has the story '${op.want}'.`, "want");
      const story: Story = {
        id: ctx.newId("sto"),
        roleId: role.id,
        want: op.want,
        soThat: op.soThat ?? "",
        featureId: feature?.id ?? null,
      };
      return withReq(spec, { ...r, stories: [...r.stories, story] });
    }

    case "updateStory": {
      const s = findStory(r, op.story);
      const next: Story = {
        ...s,
        ...(op.role !== undefined ? { roleId: findItem(r.roles, op.role, "Role", "role").id } : {}),
        ...(op.want !== undefined ? { want: op.want } : {}),
        ...(op.soThat !== undefined ? { soThat: op.soThat } : {}),
        ...(op.feature !== undefined
          ? { featureId: op.feature === null ? null : findItem(r.features, op.feature, "Feature", "feature").id }
          : {}),
      };
      return withReq(spec, { ...r, stories: replaceById(r.stories, s.id, next) });
    }

    case "removeStory": {
      const s = findStory(r, op.story);
      return withReq(spec, { ...r, stories: removeById(r.stories, s.id) });
    }

    case "addNote":
      return withReq(spec, { ...r, notes: [...r.notes, { id: ctx.newId("nte"), category: op.category, text: op.text }] });

    case "removeNote": {
      const note = r.notes.find((n) => n.id === op.note);
      if (!note) invalid(`Note '${op.note}' does not exist.`, "note");
      return withReq(spec, { ...r, notes: removeById(r.notes, note.id) });
    }
  }
}

export function applyRequirementsSection(
  spec: Spec,
  ops: readonly RequirementsOp[],
  indexOf: (i: number) => number,
  ctx: ModuleContext,
): SectionResult {
  const r = runModuleOps(spec, ops, (draft, op, warn) => step(draft, op, ctx, warn), indexOf);
  return { spec: r.section, errors: r.ok ? [] : r.errors, warnings: r.warnings };
}

const DESCRIBE: Record<RequirementsOp["op"], (op: never) => string> = {
  setAppInfo: (op: Extract<RequirementsOp, { op: "setAppInfo" }>) =>
    op.appName !== undefined && op.pitch !== undefined
      ? `Name the app '${op.appName}' and set the pitch`
      : op.appName !== undefined
        ? `Name the app '${op.appName}'`
        : "Set the pitch",
  addFeature: (op: Extract<RequirementsOp, { op: "addFeature" }>) =>
    `Add feature ${op.name}${op.priority === "later" ? " (later)" : ""}`,
  updateFeature: (op: Extract<RequirementsOp, { op: "updateFeature" }>) =>
    op.name ? `Rename feature ${op.feature} to ${op.name}` : `Update feature ${op.feature}`,
  removeFeature: (op: Extract<RequirementsOp, { op: "removeFeature" }>) => `Remove feature ${op.feature}`,
  addRole: (op: Extract<RequirementsOp, { op: "addRole" }>) => `Add role ${op.name}`,
  updateRole: (op: Extract<RequirementsOp, { op: "updateRole" }>) =>
    op.name ? `Rename role ${op.role} to ${op.name}` : `Update role ${op.role}`,
  removeRole: (op: Extract<RequirementsOp, { op: "removeRole" }>) => `Remove role ${op.role}`,
  addStory: (op: Extract<RequirementsOp, { op: "addStory" }>) => `Add story: as ${op.role}, I want to ${op.want}`,
  updateStory: () => "Update a user story",
  removeStory: () => "Remove a user story",
  addNote: (op: Extract<RequirementsOp, { op: "addNote" }>) => `Add ${op.category} note`,
  removeNote: () => "Remove a note",
};

export const describeRequirementsOp = (op: RequirementsOp): string => DESCRIBE[op.op](op as never);

export const requirementsOpTone = (op: RequirementsOp): "add" | "remove" | "change" =>
  op.op.startsWith("add") ? "add" : op.op.startsWith("remove") ? "remove" : "change";
