/** Small naming helpers shared by the editor and the dashboard. */

/** A free "<name> copy" (then "copy 2", "copy 3"…) for duplicating a named item; case-insensitive. */
export function copyName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  for (let i = 1; ; i++) {
    const candidate = `${name} copy${i === 1 ? "" : ` ${i}`}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** A project name from the first words of an idea ("a marketplace for local bakers, with…" → "A marketplace for local bakers, with"). */
export function nameFromIdea(idea: string): string {
  const words = idea.replace(/\s+/g, " ").trim().split(" ").slice(0, 6).join(" ");
  const clean = words.replace(/[.,;:!?]+$/, "");
  return (clean.charAt(0).toUpperCase() + clean.slice(1)).slice(0, 60) || "Untitled project";
}
