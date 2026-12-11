import { z } from "zod";

/**
 * Design: the visual system of the USER'S app (never Archly's own UI). Colour
 * tokens exist for light and dark; typography is a Google Font pair plus a
 * modular type scale. Every value is plain data, so theme files (Tailwind,
 * CSS variables, shadcn/ui) are generated deterministically from it.
 */

export const COLOR_TOKENS = [
  "primary",
  "secondary",
  "accent",
  "background",
  "surface",
  "text",
  "muted",
  "success",
  "warning",
  "danger",
] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];

export const COLOR_MODES = ["light", "dark"] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

export const DENSITIES = ["compact", "comfortable", "spacious"] as const;
export type Density = (typeof DENSITIES)[number];

export const SHADOWS = ["none", "subtle", "medium", "strong"] as const;
export type ShadowStyle = (typeof SHADOWS)[number];

export const COMPONENT_STYLES = ["flat", "soft", "outlined"] as const;
export type ComponentStyle = (typeof COMPONENT_STYLES)[number];

/** Google Fonts offered in the studio (a curated list keeps previews fast and names valid). */
export const FONTS = [
  "Inter",
  "Roboto",
  "Open Sans",
  "Lato",
  "Poppins",
  "Montserrat",
  "Nunito",
  "Work Sans",
  "DM Sans",
  "Manrope",
  "Plus Jakarta Sans",
  "Space Grotesk",
  "Outfit",
  "Rubik",
  "Fredoka",
  "Quicksand",
  "IBM Plex Sans",
  "Source Sans 3",
  "Merriweather",
  "Playfair Display",
  "Lora",
  "Libre Baskerville",
  "Fraunces",
  "DM Serif Display",
] as const;
export type FontName = (typeof FONTS)[number];

export const SERIF_FONTS: readonly FontName[] = [
  "Merriweather",
  "Playfair Display",
  "Lora",
  "Libre Baskerville",
  "Fraunces",
  "DM Serif Display",
];

export const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour like #4f46e5.")
  .transform((s) => s.toLowerCase());

export const colorTokensSchema = z.strictObject({
  primary: hexColor,
  secondary: hexColor,
  accent: hexColor,
  background: hexColor,
  surface: hexColor,
  text: hexColor,
  muted: hexColor,
  success: hexColor,
  warning: hexColor,
  danger: hexColor,
});

export const typographySchema = z.strictObject({
  heading: z.enum(FONTS),
  body: z.enum(FONTS),
  /** Base body size in px. */
  baseSize: z.number().int().min(12).max(20),
  /** Modular scale ratio between heading levels. */
  scale: z.number().min(1.067).max(1.618),
});

export const designSchema = z.strictObject({
  presetId: z.string().max(64).nullable(),
  colors: z.strictObject({ light: colorTokensSchema, dark: colorTokensSchema }),
  typography: typographySchema,
  /** Corner radius in px. */
  radius: z.number().int().min(0).max(32),
  density: z.enum(DENSITIES),
  shadow: z.enum(SHADOWS),
  componentStyle: z.enum(COMPONENT_STYLES),
});

export type ColorTokens = z.infer<typeof colorTokensSchema>;
export type Typography = z.infer<typeof typographySchema>;
export type Design = z.infer<typeof designSchema>;

/** The starting design (the "Clean SaaS" values) before any preset is picked. */
export function defaultDesign(): Design {
  return {
    presetId: null,
    colors: {
      light: {
        primary: "#4f46e5",
        secondary: "#0284c7",
        accent: "#d97706",
        background: "#ffffff",
        surface: "#f8fafc",
        text: "#0f172a",
        muted: "#64748b",
        success: "#15803d",
        warning: "#b45309",
        danger: "#dc2626",
      },
      dark: {
        primary: "#818cf8",
        secondary: "#38bdf8",
        accent: "#fbbf24",
        background: "#0b1120",
        surface: "#111827",
        text: "#f1f5f9",
        muted: "#94a3b8",
        success: "#4ade80",
        warning: "#fbbf24",
        danger: "#f87171",
      },
    },
    typography: { heading: "Inter", body: "Inter", baseSize: 16, scale: 1.25 },
    radius: 8,
    density: "comfortable",
    shadow: "subtle",
    componentStyle: "soft",
  };
}
