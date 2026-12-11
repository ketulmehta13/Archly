import type { Design } from "./schema";

/**
 * Curated starting points for the user's app design. Each preset is a full
 * design (both colour modes pass WCAG AA for body text; a unit test checks it),
 * so applying one replaces everything and the user tweaks from there.
 */

export interface DesignPreset {
  id: string;
  name: string;
  /** One line about the feel and who it suits. */
  description: string;
  design: Omit<Design, "presetId">;
}

export const DESIGN_PRESETS: readonly DesignPreset[] = [
  {
    id: "clean-saas",
    name: "Clean SaaS",
    description: "Crisp indigo on white. Safe for dashboards and B2B tools.",
    design: {
      colors: {
        light: {
          primary: "#4f46e5", secondary: "#0284c7", accent: "#d97706", background: "#ffffff", surface: "#f8fafc",
          text: "#0f172a", muted: "#64748b", success: "#15803d", warning: "#b45309", danger: "#dc2626",
        },
        dark: {
          primary: "#818cf8", secondary: "#38bdf8", accent: "#fbbf24", background: "#0b1120", surface: "#111827",
          text: "#f1f5f9", muted: "#94a3b8", success: "#4ade80", warning: "#fbbf24", danger: "#f87171",
        },
      },
      typography: { heading: "Inter", body: "Inter", baseSize: 16, scale: 1.25 },
      radius: 8,
      density: "comfortable",
      shadow: "subtle",
      componentStyle: "soft",
    },
  },
  {
    id: "calm-health",
    name: "Calm Health",
    description: "Soft teal and generous spacing. Trustworthy, for health and wellbeing.",
    design: {
      colors: {
        light: {
          primary: "#0f766e", secondary: "#0369a1", accent: "#c2410c", background: "#ffffff", surface: "#f0fdfa",
          text: "#134e4a", muted: "#4b6b67", success: "#15803d", warning: "#a16207", danger: "#b91c1c",
        },
        dark: {
          primary: "#2dd4bf", secondary: "#7dd3fc", accent: "#fdba74", background: "#071a19", surface: "#0d2624",
          text: "#e6fffb", muted: "#93b8b3", success: "#4ade80", warning: "#facc15", danger: "#fca5a5",
        },
      },
      typography: { heading: "Nunito", body: "Nunito", baseSize: 17, scale: 1.2 },
      radius: 12,
      density: "spacious",
      shadow: "subtle",
      componentStyle: "soft",
    },
  },
  {
    id: "playful",
    name: "Playful",
    description: "Bright pink and violet with round corners. For consumer and social apps.",
    design: {
      colors: {
        light: {
          primary: "#be185d", secondary: "#7c3aed", accent: "#ea580c", background: "#fffbfe", surface: "#fdf2f8",
          text: "#3b0a2a", muted: "#7a5a6e", success: "#15803d", warning: "#b45309", danger: "#dc2626",
        },
        dark: {
          primary: "#f472b6", secondary: "#c4b5fd", accent: "#fdba74", background: "#1a0a14", surface: "#2a1020",
          text: "#fdf2f8", muted: "#d1a9c2", success: "#4ade80", warning: "#fbbf24", danger: "#f87171",
        },
      },
      typography: { heading: "Fredoka", body: "Nunito", baseSize: 16, scale: 1.25 },
      radius: 20,
      density: "comfortable",
      shadow: "medium",
      componentStyle: "soft",
    },
  },
  {
    id: "dark-dev",
    name: "Developer Dark",
    description: "Minimal, high contrast, mono accents. For developer tools.",
    design: {
      colors: {
        light: {
          primary: "#15803d", secondary: "#2563eb", accent: "#9333ea", background: "#fafafa", surface: "#f4f4f5",
          text: "#09090b", muted: "#52525b", success: "#15803d", warning: "#a16207", danger: "#dc2626",
        },
        dark: {
          primary: "#4ade80", secondary: "#60a5fa", accent: "#c084fc", background: "#09090b", surface: "#18181b",
          text: "#fafafa", muted: "#a1a1aa", success: "#4ade80", warning: "#facc15", danger: "#f87171",
        },
      },
      typography: { heading: "Space Grotesk", body: "IBM Plex Sans", baseSize: 15, scale: 1.2 },
      radius: 4,
      density: "compact",
      shadow: "none",
      componentStyle: "outlined",
    },
  },
  {
    id: "editorial",
    name: "Editorial",
    description: "Serif headings and quiet ink colours. For blogs, magazines and docs.",
    design: {
      colors: {
        light: {
          primary: "#9f1239", secondary: "#1e3a8a", accent: "#b45309", background: "#fffdf8", surface: "#f7f3ea",
          text: "#1c1917", muted: "#57534e", success: "#166534", warning: "#92400e", danger: "#b91c1c",
        },
        dark: {
          primary: "#fda4af", secondary: "#93c5fd", accent: "#fcd34d", background: "#151311", surface: "#211e1b",
          text: "#f5f0e8", muted: "#b5aca1", success: "#86efac", warning: "#fcd34d", danger: "#fca5a5",
        },
      },
      typography: { heading: "Playfair Display", body: "Source Sans 3", baseSize: 18, scale: 1.333 },
      radius: 2,
      density: "spacious",
      shadow: "none",
      componentStyle: "flat",
    },
  },
  {
    id: "fintech",
    name: "Fintech",
    description: "Deep navy with emerald accents. Confident, for money and data.",
    design: {
      colors: {
        light: {
          primary: "#1e3a8a", secondary: "#047857", accent: "#ca8a04", background: "#ffffff", surface: "#f1f5f9",
          text: "#0b1324", muted: "#4b5563", success: "#047857", warning: "#a16207", danger: "#b91c1c",
        },
        dark: {
          primary: "#93c5fd", secondary: "#34d399", accent: "#fde047", background: "#060b18", surface: "#0e1628",
          text: "#e8eefc", muted: "#9aa7bd", success: "#34d399", warning: "#fde047", danger: "#fca5a5",
        },
      },
      typography: { heading: "Manrope", body: "Inter", baseSize: 15, scale: 1.25 },
      radius: 6,
      density: "compact",
      shadow: "subtle",
      componentStyle: "outlined",
    },
  },
  {
    id: "warm-market",
    name: "Warm Market",
    description: "Terracotta and cream. Friendly, for shops and marketplaces.",
    design: {
      colors: {
        light: {
          primary: "#c2410c", secondary: "#a16207", accent: "#0f766e", background: "#fffaf5", surface: "#fdf0e4",
          text: "#2b160b", muted: "#6f5646", success: "#166534", warning: "#92400e", danger: "#b91c1c",
        },
        dark: {
          primary: "#fb923c", secondary: "#facc15", accent: "#5eead4", background: "#1a0f08", surface: "#28180d",
          text: "#fff3e8", muted: "#c9ab95", success: "#86efac", warning: "#fde68a", danger: "#fca5a5",
        },
      },
      typography: { heading: "DM Serif Display", body: "DM Sans", baseSize: 16, scale: 1.25 },
      radius: 10,
      density: "comfortable",
      shadow: "medium",
      componentStyle: "soft",
    },
  },
  {
    id: "nature",
    name: "Nature",
    description: "Forest greens and earthy neutrals. For outdoor, food and eco brands.",
    design: {
      colors: {
        light: {
          primary: "#3f6212", secondary: "#166534", accent: "#a16207", background: "#fbfdf7", surface: "#f1f6e8",
          text: "#1a2e05", muted: "#55634a", success: "#166534", warning: "#92400e", danger: "#b91c1c",
        },
        dark: {
          primary: "#a3e635", secondary: "#86efac", accent: "#fcd34d", background: "#0a1205", surface: "#141f0c",
          text: "#f0f9e6", muted: "#a6b597", success: "#86efac", warning: "#fcd34d", danger: "#fca5a5",
        },
      },
      typography: { heading: "Outfit", body: "Work Sans", baseSize: 16, scale: 1.25 },
      radius: 14,
      density: "comfortable",
      shadow: "subtle",
      componentStyle: "soft",
    },
  },
];

export const findPreset = (id: string | null | undefined) => DESIGN_PRESETS.find((p) => p.id === id);
