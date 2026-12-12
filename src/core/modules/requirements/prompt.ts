import type { Spec } from "../../spec/types";
import { COMPLEXITIES, NOTE_CATEGORIES, PRIORITIES } from "./schema";
import type { Requirements } from "./schema";

/** Prompt pieces for the Requirements agent (see server/ai/module-draft). */

export const REQUIREMENTS_ROLE =
  "an experienced product manager. You turn an app idea into clear requirements: the app's name and pitch, its features (with MVP or later priority and a rough complexity), the user roles, user stories and non-functional notes";

export const REQUIREMENTS_OP_REFERENCE = `Ops (features and roles are referenced by name; stories and notes by id):
  {"op":"setAppInfo","appName"?:string,"pitch"?:string}               pitch: one sentence, max 300 chars
  {"op":"addFeature","name":string,"description"?:string,"priority"?:${PRIORITIES.map((p) => `"${p}"`).join("|")},"complexity"?:${COMPLEXITIES.map((c) => `"${c}"`).join("|")}}
  {"op":"updateFeature","feature":<name>,"name"?,"description"?,"priority"?,"complexity"?}
  {"op":"removeFeature","feature":<name>}
  {"op":"addRole","name":string,"description"?:string}
  {"op":"updateRole","role":<name>,"name"?,"description"?}
  {"op":"removeRole","role":<name>}                                    also removes that role's stories
  {"op":"addStory","role":<role name>,"want":string,"soThat"?:string,"feature"?:<feature name>|null}
  {"op":"updateStory","story":<story id>,"role"?,"want"?,"soThat"?,"feature"?}
  {"op":"removeStory","story":<story id>}
  {"op":"addNote","category":${NOTE_CATEGORIES.map((c) => `"${c}"`).join("|")},"text":string}
  {"op":"removeNote","note":<note id>}

Conventions:
  - Feature names are short title-case noun phrases ("Shopping Cart", "Order History"). Roles are singular ("Customer", "Admin").
  - "want" completes "As a <role>, I want to ..." and starts with a verb ("browse products"). "soThat" completes "so that ...".
  - Ops run in order: add a role or feature before a story that refers to it.
  - MVP = what the first release cannot ship without. Keep the MVP small; nice-to-haves are "later".
  - complexity: small (a form or list), medium (a flow with several screens or rules), large (payments, real-time, search, integrations).`;

export const REQUIREMENTS_EXAMPLE = `Example. Request: "a booking app for a yoga studio". Response:
{"reply":"Drafted a yoga studio booking app with three MVP features, two roles and their key stories.","ops":[
 {"op":"setAppInfo","appName":"Flowbook","pitch":"Book yoga classes at your studio in two taps."},
 {"op":"addFeature","name":"Class Schedule","description":"Weekly timetable of classes with teacher and spots left.","priority":"mvp","complexity":"small"},
 {"op":"addFeature","name":"Booking","description":"Reserve and cancel a spot in a class.","priority":"mvp","complexity":"medium"},
 {"op":"addFeature","name":"Memberships","description":"Class packs and monthly passes paid online.","priority":"later","complexity":"large"},
 {"op":"addRole","name":"Member","description":"Books classes."},
 {"op":"addRole","name":"Studio Admin","description":"Manages classes and teachers."},
 {"op":"addStory","role":"Member","want":"see this week's classes","soThat":"I can plan my practice","feature":"Class Schedule"},
 {"op":"addStory","role":"Member","want":"book a spot in a class","soThat":"I am sure to get in","feature":"Booking"},
 {"op":"addStory","role":"Studio Admin","want":"add classes to the schedule","feature":"Class Schedule"},
 {"op":"addNote","category":"accessibility","text":"Booking must work with a screen reader and keyboard only."}]}`;

/** Requirements as compact text for prompts (ids included so the model can reference stories). */
/**
 * Requirements as prompt text. `withIds` keeps story and note ids, which the
 * Requirements agent needs to edit them; other agents get readable text only.
 */
export function requirementsToText(r: Requirements, withIds = true): string {
  if (!r.appName && !r.pitch && r.features.length === 0 && r.roles.length === 0) return "(empty: nothing written yet)";
  const roleName = (id: string) => r.roles.find((x) => x.id === id)?.name ?? "?";
  const featureName = (id: string | null) => (id ? (r.features.find((x) => x.id === id)?.name ?? "?") : null);
  const lines = [`App: ${r.appName || "(no name)"}${r.pitch ? ` (${r.pitch})` : ""}`];
  lines.push("Features:");
  for (const f of r.features)
    lines.push(`  - ${f.name} [${f.priority}, ${f.complexity}]${f.description ? `: ${f.description}` : ""}`);
  if (!r.features.length) lines.push("  (none)");
  lines.push("Roles:");
  for (const x of r.roles) lines.push(`  - ${x.name}${x.description ? `: ${x.description}` : ""}`);
  if (!r.roles.length) lines.push("  (none)");
  lines.push("Stories:");
  for (const s of r.stories) {
    const f = featureName(s.featureId);
    lines.push(
      `  - ${withIds ? `${s.id}: ` : ""}As ${roleName(s.roleId)}, I want to ${s.want}${s.soThat ? ` so that ${s.soThat}` : ""}${f ? ` [${f}]` : ""}`,
    );
  }
  if (!r.stories.length) lines.push("  (none)");
  if (r.notes.length) {
    lines.push("Notes:");
    for (const n of r.notes) lines.push(`  - ${withIds ? `${n.id} ` : ""}(${n.category}): ${n.text}`);
  }
  return lines.join("\n");
}

/** Context the Requirements agent sees: only its own section. */
export const requirementsContext = (spec: Spec): string => `Current requirements:\n${requirementsToText(spec.requirements)}`;
