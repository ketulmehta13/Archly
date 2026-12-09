import { AiProviderError } from "./types";
import type { AiProvider, CompletionRequest } from "./types";

/**
 * Google Gemini generateContent API over fetch. JSON mode keeps the output
 * parseable; the shape itself is enforced by the shared Zod validation and
 * retry loop (Gemini's response-schema dialect is narrower than our ops).
 */

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
}

export function createGeminiProvider(apiKey: string, model = DEFAULT_GEMINI_MODEL): AiProvider {
  return {
    name: "gemini",
    model,
    async complete(req: CompletionRequest): Promise<string> {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const body = {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: req.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 8192 },
      };

      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify(body),
          signal: req.signal,
        });
      } catch (e) {
        throw new AiProviderError(`Could not reach Gemini: ${e instanceof Error ? e.message : String(e)}`);
      }

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new AiProviderError(`Gemini returned ${res.status}: ${detail.slice(0, 300)}`, res.status);
      }

      const data = (await res.json()) as GeminiResponse;
      if (data.usageMetadata)
        req.onUsage?.({
          inputTokens: data.usageMetadata.promptTokenCount ?? 0,
          outputTokens: data.usageMetadata.candidatesTokenCount ?? 0,
          cachedTokens: data.usageMetadata.cachedContentTokenCount ?? 0,
        });
      if (data.promptFeedback?.blockReason)
        throw new AiProviderError(`Gemini blocked the request (${data.promptFeedback.blockReason}).`);
      const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
      if (!text) throw new AiProviderError("Gemini returned an empty response.");
      return text;
    },
  };
}
