/**
 * Pulls the JSON object out of a model's text output. Models sometimes wrap
 * JSON in ```json fences or add a sentence before it; anything that still does
 * not parse is reported back to the model on retry.
 */
export type JsonExtract = { ok: true; value: unknown } | { ok: false; error: string };

export function extractJson(text: string): JsonExtract {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "The response was empty." };

  const candidates: string[] = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));

  let lastError = "";
  for (const c of candidates) {
    try {
      return { ok: true, value: JSON.parse(c) as unknown };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  return {
    ok: false,
    error: `The response was not valid JSON (${lastError}). Return only a JSON object of the form {"reply": string, "ops": Op[]}.`,
  };
}
