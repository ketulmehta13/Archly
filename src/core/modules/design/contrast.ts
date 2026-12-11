import { contrast, ensureContrast, readableOn } from "./color";
import type { ColorMode, ColorToken, ColorTokens, Design } from "./schema";

/**
 * The colour pairs every app screen relies on, with the WCAG 2.x minimum each
 * needs: 4.5:1 for text, 3:1 for icons and badges. Shared by the validator,
 * the studio's contrast table and the deterministic `fixContrast` op.
 */

export interface ContrastCheck {
  id: string;
  label: string;
  /** The token the fix changes. */
  token: ColorToken;
  fg: string;
  bg: string;
  ratio: number;
  min: number;
}

export function contrastChecks(c: ColorTokens): ContrastCheck[] {
  const pair = (id: string, label: string, token: ColorToken, fg: string, bg: string, min: number): ContrastCheck => ({
    id,
    label,
    token,
    fg,
    bg,
    ratio: contrast(fg, bg),
    min,
  });
  return [
    pair("text-bg", "Text on background", "text", c.text, c.background, 4.5),
    pair("text-surface", "Text on cards", "text", c.text, c.surface, 4.5),
    pair("muted-bg", "Secondary text", "muted", c.muted, c.background, 4.5),
    pair("primary-bg", "Links (primary on background)", "primary", c.primary, c.background, 4.5),
    pair("button", "Button label on primary", "primary", readableOn(c.primary), c.primary, 4.5),
    pair("danger-bg", "Error text", "danger", c.danger, c.background, 4.5),
    pair("success-bg", "Success badges", "success", c.success, c.background, 3),
    pair("warning-bg", "Warning badges", "warning", c.warning, c.background, 3),
  ];
}

export const failingChecks = (c: ColorTokens) => contrastChecks(c).filter((x) => x.ratio < x.min);

/** The value a token needs to pass every check it is part of (unchanged when it already passes). */
export function fixedToken(c: ColorTokens, token: ColorToken): string {
  let value = c[token];
  for (const check of contrastChecks(c).filter((x) => x.token === token && x.ratio < x.min)) {
    if (check.id === "button") {
      // Push the primary away from the label colour until the label reads on it.
      value = ensureContrast(value, readableOn(value), check.min);
    } else {
      const against = token === "text" ? [c.background, c.surface] : [c.background];
      for (const bg of against) value = ensureContrast(value, bg, check.min);
    }
  }
  return value;
}

/** Fixes every failing pair of a mode by nudging the foreground tokens. */
export function fixContrastTokens(c: ColorTokens): ColorTokens {
  let next = { ...c };
  // Twice: fixing primary for links can affect the button label check, and vice versa.
  for (let pass = 0; pass < 2; pass++)
    for (const check of failingChecks(next)) next = { ...next, [check.token]: fixedToken(next, check.token) };
  return next;
}

export function fixDesignContrast(d: Design, modes: readonly ColorMode[]): Design {
  const colors = { ...d.colors };
  for (const m of modes) colors[m] = fixContrastTokens(colors[m]);
  return { ...d, colors };
}
