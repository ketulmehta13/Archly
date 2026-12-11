import { describe, expect, it } from "vitest";
import { contrast, ensureContrast, grade, hslTriplet, readableOn } from "@/core/modules/design/color";
import { cssVariables, designTokensJson, googleFontsHref, shadcnTheme, tailwindTheme, typeScale } from "@/core/modules/design/codegen";
import { contrastChecks, failingChecks } from "@/core/modules/design/contrast";
import { DESIGN_PRESETS } from "@/core/modules/design/presets";
import { previewHtml } from "@/core/modules/design/preview";
import { defaultDesign } from "@/core/modules/design/schema";
import { validateDesign } from "@/core/modules/design/validate";
import { applySpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import { moduleProgress } from "@/core/spec/progress";
import { sequentialIds } from "@/core/schema/ids";
import { emptyExtras, joinSpec } from "@/core/spec/types";
import type { Spec } from "@/core/spec/types";
import { mockModuleDraft } from "@/server/ai/mock-modules";
import { build } from "../helpers";

const ctx = () => ({ newId: sequentialIds(700) });
const base = (): Spec => joinSpec(build([]), emptyExtras());

function apply(spec: Spec, ops: SpecOp[]): Spec {
  const r = applySpecOps(spec, ops, ctx());
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.code}: ${e.message}`).join("; "));
  return r.spec;
}

describe("colour maths", () => {
  it("computes WCAG contrast ratios and grades", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect(grade(7.1)).toBe("AAA");
    expect(grade(4.6)).toBe("AA");
    expect(grade(3.2)).toBe("AA Large");
    expect(grade(2)).toBe("Fail");
    expect(readableOn("#ffff00")).toBe("#0b0b0b");
    expect(readableOn("#1e3a8a")).toBe("#ffffff");
    expect(hslTriplet("#ff0000")).toBe("0 100% 50%");
  });

  it("nudges a colour just enough to reach a target contrast", () => {
    const fixed = ensureContrast("#9ca3af", "#ffffff", 4.5);
    expect(contrast(fixed, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(ensureContrast("#111111", "#ffffff", 4.5)).toBe("#111111");
  });
});

describe("presets", () => {
  it.each(DESIGN_PRESETS.map((p) => [p.name, p] as const))("%s passes every contrast check in both modes", (_, p) => {
    expect(failingChecks(p.design.colors.light)).toEqual([]);
    expect(failingChecks(p.design.colors.dark)).toEqual([]);
  });

  it("the default design passes too, and applying a preset marks the design step done", () => {
    expect(validateDesign(base())).toEqual([]);
    expect(moduleProgress(base()).design.status).toBe("empty");
    const s = apply(base(), [{ op: "applyPreset", preset: "editorial" }]);
    expect(s.design.presetId).toBe("editorial");
    expect(s.design.typography.heading).toBe("Playfair Display");
    expect(moduleProgress(s).design.status).toBe("done");
  });
});

describe("design ops", () => {
  it("sets a brand colour in both modes, deriving a readable dark value", () => {
    const s = apply(base(), [{ op: "setColor", token: "primary", value: "#15803D" }]);
    expect(s.design.colors.light.primary).toBe("#15803d");
    expect(contrast(s.design.colors.dark.primary, s.design.colors.dark.background)).toBeGreaterThanOrEqual(4.5);
  });

  it("refuses to set a neutral colour for both modes at once, and rejects unknown presets", () => {
    expect(applySpecOps(base(), [{ op: "setColor", token: "background", value: "#000000" }], ctx()).ok).toBe(false);
    expect(applySpecOps(base(), [{ op: "applyPreset", preset: "nope" }], ctx()).ok).toBe(false);
    expect(applySpecOps(base(), [{ op: "setColor", token: "background", value: "#000000", mode: "dark" }], ctx()).ok).toBe(true);
  });

  it("fixContrast repairs every failing pair, and resetDesign restores the default", () => {
    let s = apply(base(), [
      { op: "setColor", token: "muted", value: "#cccccc", mode: "light" },
      { op: "setColor", token: "primary", value: "#ffe066", mode: "light" },
    ]);
    expect(failingChecks(s.design.colors.light).length).toBeGreaterThan(0);
    s = apply(s, [{ op: "fixContrast", mode: "light" }]);
    expect(failingChecks(s.design.colors.light)).toEqual([]);
    s = apply(s, [{ op: "resetDesign" }]);
    expect(s.design).toEqual(defaultDesign());
  });

  it("updates typography and shape partially", () => {
    const s = apply(base(), [
      { op: "setTypography", heading: "Poppins", scale: 1.333 },
      { op: "setShape", radius: 16, shadow: "none" },
    ]);
    expect(s.design.typography).toMatchObject({ heading: "Poppins", body: "Inter", baseSize: 16, scale: 1.333 });
    expect(s.design).toMatchObject({ radius: 16, shadow: "none", density: "comfortable" });
  });
});

describe("design validator", () => {
  it("reports each failing pair per mode with a fix that passes", () => {
    let s = apply(base(), [{ op: "setColor", token: "text", value: "#aaaaaa", mode: "light" }]);
    const issues = validateDesign(s).filter((i) => i.rule === "low-contrast");
    expect(issues.map((i) => i.id)).toEqual(["ds:contrast:light:text-bg", "ds:contrast:light:text-surface"]);
    s = apply(s, issues[0]!.fix!.ops);
    expect(validateDesign(s).filter((i) => i.rule === "low-contrast")).toEqual([]);
  });

  it("warns about small body text", () => {
    const s = apply(base(), [{ op: "setTypography", baseSize: 13 }]);
    const issue = validateDesign(s).find((i) => i.rule === "small-text")!;
    expect(validateDesign(apply(s, issue.fix!.ops))).toEqual([]);
  });
});

describe("theme codegen", () => {
  const d = apply(base(), [{ op: "applyPreset", preset: "warm-market" }]).design;

  it("emits CSS variables, a Tailwind v4 theme, shadcn/ui variables and tokens, deterministically", () => {
    const css = cssVariables(d);
    expect(css).toContain("--color-primary: #c2410c;");
    expect(css).toContain(".dark {");
    expect(tailwindTheme(d)).toContain("@theme {");
    expect(tailwindTheme(d)).toContain('--font-heading: "DM Serif Display", Georgia, serif;');
    expect(shadcnTheme(d)).toMatch(/--primary: \d+ \d+% \d+%;/);
    expect(JSON.parse(designTokensJson(d)).color.dark.primary.$value).toBe("#fb923c");
    expect(cssVariables(d)).toBe(css);
    expect(googleFontsHref(d)).toBe(
      "https://fonts.googleapis.com/css2?family=DM+Serif+Display:wght@400;500;600;700&family=DM+Sans:wght@400;500;600;700&display=swap",
    );
  });

  it("derives a modular type scale", () => {
    expect(typeScale(defaultDesign())).toMatchObject({ base: 16, h5: 20, h4: 25, small: 13 });
  });
});

describe("live preview", () => {
  it("is a static page with the design applied and the app's text escaped", () => {
    const html = previewHtml(defaultDesign(), "dark", { appName: "<script>x</script>", pitch: "", menu: ["Home", "Shop"] });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain(defaultDesign().colors.dark.background);
    expect(html).toContain(">Shop</a>");
  });
});

describe("design mock agent", () => {
  it("drafts valid ops for common requests", () => {
    const cases: [string, string][] = [
      ["Calm and trustworthy, for a health app", "applyPreset"],
      ["make the primary colour green", "setColor"],
      ["use Poppins", "setTypography"],
      ["rounded corners", "setShape"],
      ["fix contrast", "fixContrast"],
    ];
    for (const [request, op] of cases) {
      const d = mockModuleDraft("design", base(), request);
      expect(d.ops[0]?.op, request).toBe(op);
      expect(applySpecOps(base(), d.ops as SpecOp[], ctx()).ok, request).toBe(true);
    }
    expect(mockModuleDraft("design", base(), "Calm and trustworthy, for a health app").ops[0]).toEqual({
      op: "applyPreset",
      preset: "calm-health",
    });
  });

  it("every contrast check covers text, links, buttons and status colours", () => {
    expect(contrastChecks(defaultDesign().colors.light).map((c) => c.id)).toEqual([
      "text-bg",
      "text-surface",
      "muted-bg",
      "primary-bg",
      "button",
      "danger-bg",
      "success-bg",
      "warning-bg",
    ]);
  });
});
