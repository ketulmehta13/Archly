import type { SpecIssue } from "../../spec/issues";
import type { Spec } from "../../spec/types";
import { ratioLabel } from "./color";
import { contrastChecks, fixedToken } from "./contrast";
import type { DesignOp } from "./ops";
import { COLOR_MODES } from "./schema";

/**
 * Design validator: every checked colour pair must meet WCAG AA in both
 * modes (each failure has a one-click fix that nudges the colour just enough),
 * and body text must stay readable.
 */
export function validateDesign(spec: Spec): SpecIssue[] {
  const d = spec.design;
  const issues: SpecIssue[] = [];
  for (const mode of COLOR_MODES) {
    const c = d.colors[mode];
    for (const check of contrastChecks(c)) {
      if (check.ratio >= check.min) continue;
      const value = fixedToken(c, check.token);
      const ops: DesignOp[] = [{ op: "setColor", token: check.token, value, mode }];
      issues.push({
        id: `ds:contrast:${mode}:${check.id}`,
        module: "design",
        rule: "low-contrast",
        severity: check.ratio < 3 ? "error" : "warning",
        title: `Low contrast (${mode})`,
        message: `${check.label} is ${ratioLabel(check.ratio)}:1 in ${mode} mode; WCAG AA needs ${check.min}:1.`,
        target: { kind: "color", id: `${mode}.${check.token}` },
        fix: { label: `Use ${value}`, ops },
      });
    }
  }
  if (d.typography.baseSize < 14)
    issues.push({
      id: "ds:small-text",
      module: "design",
      rule: "small-text",
      severity: "warning",
      title: "Small body text",
      message: `Body text is ${d.typography.baseSize}px. 16px is easier to read on phones.`,
      fix: { label: "Use 16px", ops: [{ op: "setTypography", baseSize: 16 }] satisfies DesignOp[] },
    });
  return issues;
}
