import type { ModuleId } from "../modules/common";
import type { SpecOp } from "../ops/spec";

/**
 * Issues found by a module validator or by the cross-module consistency
 * engine. Same idea as the database lint: a stable id, a short title, an
 * actionable message, and optionally a one-click fix (ops that go through the
 * normal dispatcher and history) or a prompt for the module's AI.
 */

export type IssueSeverity = "error" | "warning" | "info";

export interface IssueTarget {
  /** e.g. "feature", "role", "story", "table", "endpoint", "page", "color". */
  kind: string;
  id: string;
}

export interface SpecIssue {
  /** Stable while the problem persists (used for dismissals and React keys). */
  id: string;
  module: ModuleId;
  rule: string;
  severity: IssueSeverity;
  title: string;
  message: string;
  target?: IssueTarget;
  fix?: { label: string; ops: SpecOp[] };
  /** A request the module's AI can act on to fix it. */
  aiPrompt?: string;
  /** The module's main action (e.g. "Generate endpoints") resolves it: the UI links there instead of repeating it. */
  primary?: boolean;
}

export const SEVERITY_ORDER: Record<IssueSeverity, number> = { error: 0, warning: 1, info: 2 };

export const sortIssues = (issues: SpecIssue[]): SpecIssue[] =>
  [...issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.id.localeCompare(b.id));
