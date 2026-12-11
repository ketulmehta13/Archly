import { z } from "zod";
import type { Spec } from "../../spec/types";
import { invalid, runModuleOps } from "../common";
import type { ModuleContext } from "../common";
import type { SectionResult } from "../database/ops";
import { darkVariant } from "./color";
import { fixDesignContrast } from "./contrast";
import { DESIGN_PRESETS, findPreset } from "./presets";
import { COLOR_MODES, COLOR_TOKENS, COMPONENT_STYLES, defaultDesign, DENSITIES, FONTS, hexColor, SHADOWS } from "./schema";
import type { ColorMode, ColorToken, Design } from "./schema";

/**
 * Design ops: presets, colour tokens per mode, typography and shape. Every op
 * produces a complete, valid design; `fixContrast` nudges failing foreground
 * colours until each checked pair passes WCAG AA.
 */

const modeInput = z.enum([...COLOR_MODES, "both"]);

export const designOpSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("applyPreset"), preset: z.string().trim().min(1).max(64) }),
  z.strictObject({
    op: z.literal("setColor"),
    token: z.enum(COLOR_TOKENS),
    value: hexColor,
    /** "both" (default) derives the dark-mode value from the light one; only for brand and status colours. */
    mode: modeInput.optional(),
  }),
  z.strictObject({
    op: z.literal("setTypography"),
    heading: z.enum(FONTS).optional(),
    body: z.enum(FONTS).optional(),
    baseSize: z.number().int().min(12).max(20).optional(),
    scale: z.number().min(1.067).max(1.618).optional(),
  }),
  z.strictObject({
    op: z.literal("setShape"),
    radius: z.number().int().min(0).max(32).optional(),
    density: z.enum(DENSITIES).optional(),
    shadow: z.enum(SHADOWS).optional(),
    componentStyle: z.enum(COMPONENT_STYLES).optional(),
  }),
  z.strictObject({ op: z.literal("fixContrast"), mode: modeInput.optional() }),
  z.strictObject({ op: z.literal("resetDesign") }),
]);

export type DesignOp = z.infer<typeof designOpSchema>;
export const DESIGN_OP_KINDS: readonly string[] = designOpSchema.options.map((o) => o.shape.op.value);

/** Neutral tokens differ too much between modes to derive one from the other. */
const NEUTRAL: readonly ColorToken[] = ["background", "surface", "text", "muted"];

const modes = (m: ColorMode | "both" | undefined): ColorMode[] => (!m || m === "both" ? [...COLOR_MODES] : [m]);
const withDesign = (spec: Spec, design: Design): Spec => ({ ...spec, design });

function step(spec: Spec, op: DesignOp, warn: (m: string) => void): Spec {
  const d = spec.design;
  switch (op.op) {
    case "applyPreset": {
      const preset = findPreset(op.preset) ?? DESIGN_PRESETS.find((p) => p.name.toLowerCase() === op.preset.toLowerCase());
      if (!preset)
        invalid(`Preset '${op.preset}' does not exist. Presets: ${DESIGN_PRESETS.map((p) => `'${p.id}'`).join(", ")}.`, "preset");
      return withDesign(spec, { ...structuredClone(preset.design), presetId: preset.id });
    }

    case "setColor": {
      const mode = op.mode ?? "both";
      if (mode === "both" && NEUTRAL.includes(op.token))
        invalid(`Set '${op.token}' for one mode at a time ("mode": "light" or "dark"); neutrals differ between modes.`, "mode");
      const value = op.value.toLowerCase();
      const colors = { ...d.colors };
      if (mode === "both") {
        colors.light = { ...colors.light, [op.token]: value };
        colors.dark = { ...colors.dark, [op.token]: darkVariant(value, colors.dark.background) };
      } else colors[mode] = { ...colors[mode], [op.token]: value };
      return withDesign(spec, { ...d, colors });
    }

    case "setTypography":
      return withDesign(spec, {
        ...d,
        typography: {
          heading: op.heading ?? d.typography.heading,
          body: op.body ?? d.typography.body,
          baseSize: op.baseSize ?? d.typography.baseSize,
          scale: op.scale ?? d.typography.scale,
        },
      });

    case "setShape":
      return withDesign(spec, {
        ...d,
        radius: op.radius ?? d.radius,
        density: op.density ?? d.density,
        shadow: op.shadow ?? d.shadow,
        componentStyle: op.componentStyle ?? d.componentStyle,
      });

    case "fixContrast": {
      const next = fixDesignContrast(d, modes(op.mode));
      if (JSON.stringify(next.colors) === JSON.stringify(d.colors)) warn("Every colour pair already passes WCAG AA.");
      return withDesign(spec, next);
    }

    case "resetDesign":
      return withDesign(spec, defaultDesign());
  }
}

export function applyDesignSection(
  spec: Spec,
  ops: readonly DesignOp[],
  indexOf: (i: number) => number,
  _ctx: ModuleContext,
): SectionResult {
  const r = runModuleOps(spec, ops, step, indexOf);
  return { spec: r.section, errors: r.ok ? [] : r.errors, warnings: r.warnings };
}

export function describeDesignOp(op: DesignOp): string {
  switch (op.op) {
    case "applyPreset":
      return `Apply the ${findPreset(op.preset)?.name ?? op.preset} preset`;
    case "setColor":
      return `Set ${op.token} to ${op.value}${op.mode && op.mode !== "both" ? ` (${op.mode})` : ""}`;
    case "setTypography":
      return `Typography: ${[
        op.heading && `headings ${op.heading}`,
        op.body && `body ${op.body}`,
        op.baseSize && `${op.baseSize}px`,
        op.scale && `scale ${op.scale}`,
      ]
        .filter(Boolean)
        .join(", ")}`;
    case "setShape":
      return `Shape: ${[
        op.radius !== undefined && `radius ${op.radius}px`,
        op.density,
        op.shadow && `${op.shadow} shadows`,
        op.componentStyle,
      ]
        .filter(Boolean)
        .join(", ")}`;
    case "fixContrast":
      return `Fix colour contrast${op.mode && op.mode !== "both" ? ` (${op.mode})` : ""}`;
    case "resetDesign":
      return "Reset the design";
  }
}

export const designOpTone = (op: DesignOp): "add" | "remove" | "change" => (op.op === "resetDesign" ? "remove" : "change");
