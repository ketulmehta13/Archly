import type { Spec } from "../../spec/types";
import { ratioLabel } from "./color";
import { failingChecks } from "./contrast";
import { DESIGN_PRESETS, findPreset } from "./presets";
import { COLOR_TOKENS, COMPONENT_STYLES, DENSITIES, FONTS, SHADOWS } from "./schema";

/** Prompt pieces for the Design agent (see server/ai/module-draft). */

export const DESIGN_ROLE =
  "a senior product designer. You set the visual system of the user's app: a preset to start from, colour tokens for light and dark mode, a Google Font pairing and type scale, corner radius, density, shadows and component style, always keeping text readable (WCAG AA)";

const q = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join("|");

export const DESIGN_OP_REFERENCE = `Ops:
  {"op":"applyPreset","preset":${q(DESIGN_PRESETS.map((p) => p.id))}}   replaces the whole design; then tweak it
  {"op":"setColor","token":${q(COLOR_TOKENS)},"value":"#rrggbb","mode"?:"light"|"dark"|"both"}
      "both" (default) sets light and derives a readable dark value; background, surface, text and muted need "light" or "dark"
  {"op":"setTypography","heading"?:<font>,"body"?:<font>,"baseSize"?:12..20,"scale"?:1.067..1.618}
  {"op":"setShape","radius"?:0..32,"density"?:${q(DENSITIES)},"shadow"?:${q(SHADOWS)},"componentStyle"?:${q(COMPONENT_STYLES)}}
  {"op":"fixContrast","mode"?:"light"|"dark"|"both"}   nudges failing colours until every text pair passes WCAG AA
  {"op":"resetDesign"}
  Presets: ${DESIGN_PRESETS.map((p) => `${p.id} (${p.description})`).join("; ")}
  Fonts: ${FONTS.join(", ")}

Conventions:
  - Start from the closest preset, then change only what the request asks for.
  - Keep body text at 15 to 18px. Pair a characterful heading font with a plain body font, or use one font for both.
  - Text, secondary text, links and error text need 4.5:1 contrast on the background; finish with fixContrast when you change colours.
  - This is the user's app design, not the editor's.`;

export const DESIGN_EXAMPLE = `Example. Request: "calm and trustworthy for a clinic booking app, with a green brand colour". Response:
{"reply":"Started from Calm Health and switched the brand colour to green, with contrast checked in both modes.","ops":[
 {"op":"applyPreset","preset":"calm-health"},
 {"op":"setColor","token":"primary","value":"#15803d"},
 {"op":"fixContrast"}]}`;

export function designToText(spec: Spec): string {
  const d = spec.design;
  const lines = [
    `Preset: ${findPreset(d.presetId)?.name ?? "custom"}.`,
    `Fonts: headings ${d.typography.heading}, body ${d.typography.body}, ${d.typography.baseSize}px, scale ${d.typography.scale}.`,
    `Shape: radius ${d.radius}px, ${d.density}, ${d.shadow} shadows, ${d.componentStyle} components.`,
  ];
  for (const mode of ["light", "dark"] as const) {
    const c = d.colors[mode];
    lines.push(`${mode}: ${COLOR_TOKENS.map((t) => `${t} ${c[t]}`).join(", ")}`);
    const failing = failingChecks(c);
    if (failing.length)
      lines.push(`  failing contrast: ${failing.map((f) => `${f.label} ${ratioLabel(f.ratio)}:1 (needs ${f.min})`).join("; ")}`);
  }
  return lines.join("\n");
}

/** What the Design agent sees: the app (read-only) and the current design. */
export function designContext(spec: Spec): string {
  const r = spec.requirements;
  const app = [
    r.appName ? `App: ${r.appName}${r.pitch ? ` (${r.pitch})` : ""}` : "App: (unnamed)",
    `Audience / roles: ${r.roles.map((x) => x.name).join(", ") || "(none)"}`,
  ].join("\n");
  return `App (read-only):\n${app}\n\nCurrent design:\n${designToText(spec)}`;
}
