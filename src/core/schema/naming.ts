/** Identifier rules shared by tables, columns, enums, relations and indexes. */

export const MAX_IDENTIFIER_LENGTH = 63; // Postgres limit (MySQL allows 64)

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Enum values must also be valid Prisma enum members. */
const ENUM_VALUE_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function identifierProblem(name: string): string | null {
  if (name.length === 0) return "must not be empty";
  if (name.length > MAX_IDENTIFIER_LENGTH)
    return `must be at most ${MAX_IDENTIFIER_LENGTH} characters`;
  if (!IDENTIFIER_RE.test(name))
    return "must start with a letter or underscore and contain only letters, digits and underscores";
  return null;
}

export function enumValueProblem(value: string): string | null {
  if (value.length === 0) return "must not be empty";
  if (value.length > MAX_IDENTIFIER_LENGTH)
    return `must be at most ${MAX_IDENTIFIER_LENGTH} characters`;
  if (!ENUM_VALUE_RE.test(value))
    return "must start with a letter or underscore and contain only letters, digits and underscores";
  return null;
}

/**
 * Words reserved in Postgres and/or MySQL. Generators always quote
 * identifiers, so these are legal, but they are awkward in hand-written SQL;
 * we surface a warning rather than an error.
 */
const RESERVED = new Set([
  "all", "alter", "and", "any", "as", "asc", "between", "by", "case", "check",
  "column", "constraint", "create", "cross", "current_date", "current_time",
  "current_timestamp", "current_user", "default", "delete", "desc", "distinct",
  "drop", "else", "end", "exists", "false", "fetch", "for", "foreign", "from",
  "grant", "group", "having", "in", "index", "inner", "insert", "interval",
  "into", "is", "join", "key", "left", "like", "limit", "not", "null", "offset",
  "on", "or", "order", "outer", "primary", "references", "right", "select",
  "session_user", "set", "table", "then", "to", "true", "union", "unique",
  "update", "user", "using", "values", "when", "where", "with",
]);

export function isReservedWord(name: string): boolean {
  return RESERVED.has(name.toLowerCase());
}

/** Case-insensitive name equality (SQL identifiers are effectively so). */
export function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Naive English singularization for generated column names. */
export function singularize(word: string): string {
  const lower = word.toLowerCase();
  if (lower.endsWith("ies") && word.length > 3) return word.slice(0, -3) + "y";
  if (/(ss|sh|ch|x|z)es$/i.test(word)) return word.slice(0, -2);
  if (lower.endsWith("ss")) return word;
  if (lower.endsWith("s") && word.length > 1) return word.slice(0, -1);
  return word;
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[n]!;
}

/** Closest candidate within a small edit distance, for "did you mean" hints. */
export function closestName(target: string, candidates: string[]): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  const t = target.toLowerCase();
  for (const c of candidates) {
    const d = levenshtein(t, c.toLowerCase());
    if (d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  const threshold = Math.max(2, Math.floor(target.length / 3));
  return best !== null && bestDist <= threshold ? best : null;
}
