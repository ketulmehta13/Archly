/**
 * Colour maths for the design studio: WCAG 2.x relative luminance and
 * contrast ratios, mixing, and nudging a colour until it reaches a target
 * contrast. All colours are 6-digit lowercase hex strings.
 */

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgbToHex = ([r, g, b]: Rgb): string =>
  `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

/** WCAG relative luminance (0 = black, 1 = white). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Rounded down to 2 decimals, so a displayed 4.50 really passes 4.5. */
export const ratioLabel = (ratio: number) => (Math.floor(ratio * 100) / 100).toFixed(2);

export type WcagGrade = "AAA" | "AA" | "AA Large" | "Fail";

/** Grade for normal-size text. */
export function grade(ratio: number): WcagGrade {
  return ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA Large" : "Fail";
}

/** Mixes `a` towards `b` by `t` (0..1). */
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** Black or white text, whichever reads better on `bg`. */
export const readableOn = (bg: string): string => (contrast(bg, "#ffffff") >= contrast(bg, "#0b0b0b") ? "#ffffff" : "#0b0b0b");

/**
 * Moves `fg` towards black or white (whichever direction increases contrast
 * with `bg`) in small steps until it reaches `target`. Keeps the hue as far as
 * possible; returns `fg` unchanged if it already passes.
 */
export function ensureContrast(fg: string, bg: string, target: number): string {
  if (contrast(fg, bg) >= target) return fg;
  const towards = luminance(bg) > 0.18 ? "#000000" : "#ffffff";
  for (let t = 0.04; t <= 1; t += 0.04) {
    const c = mix(fg, towards, t);
    if (contrast(c, bg) >= target) return c;
  }
  return towards;
}

/** A dark-mode counterpart of a light-mode accent colour: lighter, so it reads on dark backgrounds. */
export function darkVariant(hex: string, darkBackground = "#0b1120"): string {
  return ensureContrast(mix(hex, "#ffffff", 0.25), darkBackground, 4.5);
}

/** HSL components ("239 84% 67%") for shadcn/ui style CSS variables. */
export function hslTriplet(hex: string): string {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255) as Rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}
