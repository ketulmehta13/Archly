/**
 * Errors and warnings produced while validating / applying ops. Messages are
 * written to be actionable: they are sent verbatim back to the LLM on retry
 * and shown to the user in draft review.
 */

export const ERROR_CODES = [
  "INVALID_SHAPE",
  "INVALID_NAME",
  "NAME_TAKEN",
  "TABLE_NOT_FOUND",
  "COLUMN_NOT_FOUND",
  "ENUM_NOT_FOUND",
  "RELATION_NOT_FOUND",
  "INDEX_NOT_FOUND",
  "VALUE_NOT_FOUND",
  "DUPLICATE_COLUMN",
  "DUPLICATE_VALUE",
  "DUPLICATE_RELATION",
  "DUPLICATE_INDEX",
  "MISSING_FIELD",
  "LAST_COLUMN",
  "EMPTY_ENUM",
  "NO_PRIMARY_KEY",
  "COMPOSITE_KEY_UNSUPPORTED",
  "COLUMN_COUNT_MISMATCH",
  "PRIMARY_KEY_DEPENDENCY",
  "RELATION_DEPENDENCY",
  "ENUM_IN_USE",
  // deferred (whole-schema) checks
  "UNSUPPORTED_TYPE",
  "INVALID_DEFAULT",
  "NULLABLE_PRIMARY_KEY",
  "NOT_INDEXABLE",
  "FK_TYPE_MISMATCH",
  "FK_TARGET_NOT_UNIQUE",
  "FK_ACTION_INVALID",
  "DANGLING_REFERENCE",
  // module (requirements, backend, frontend, design) checks
  "ITEM_NOT_FOUND",
  "DUPLICATE_ITEM",
  "INVALID_VALUE",
  "UNKNOWN_REFERENCE",
  // request-level checks
  "OUT_OF_SCOPE",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const WARNING_CODES = [
  "RESERVED_WORD",
  "NOT_NULL_WITHOUT_DEFAULT",
  "NO_PRIMARY_KEY",
  "TYPE_CHANGE",
  "INDEXES_DROPPED",
  "RELATIONS_DROPPED",
  "MODULE_NOTE",
] as const;
export type WarningCode = (typeof WARNING_CODES)[number];

export interface OpIssue<C extends string = ErrorCode | WarningCode> {
  /** Index into the submitted ops array. */
  opIndex: number;
  /** Location within the op, e.g. "ops[2].from.columns[0]". */
  path: string;
  code: C;
  message: string;
}

export type OpError = OpIssue<ErrorCode>;
export type OpWarning = OpIssue<WarningCode>;

/** Thrown inside op handlers; caught and converted to an OpError. */
export class OpFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly subPath = "",
  ) {
    super(message);
    this.name = "OpFailure";
  }
}

/** Formats errors compactly for the LLM retry prompt. */
export function formatIssuesForLlm(errors: OpError[]): string {
  return errors.map((e) => `- ${e.path} [${e.code}] ${e.message}`).join("\n");
}
