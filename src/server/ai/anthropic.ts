import { AiProviderError } from "./types";
import type { AiProvider, CompletionRequest } from "./types";

/**
 * Anthropic Messages API over fetch. Structured output is enforced by forcing
 * a single tool call whose input schema is `{ reply, ops }`; the tool input is
 * returned as JSON text for the shared validation path.
 */

const ENDPOINT = "https://api.anthropic.com/v1/messages";
export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
const TOOLS = {
  draft: { name: "propose_schema_ops", description: "Propose the reply and the list of schema ops for the user to review." },
  ask: { name: "answer_with_sql", description: "Answer the question with one read-only SQL query and a short explanation." },
} as const;

interface AnthropicContentBlock {
  type: string;
  text?: string;
  name?: string;
  input?: unknown;
}

export function createAnthropicProvider(apiKey: string, model = DEFAULT_ANTHROPIC_MODEL): AiProvider {
  return {
    name: "anthropic",
    model,
    async complete(req: CompletionRequest): Promise<string> {
      const tool = TOOLS[req.context.task ?? "draft"];
      const body = {
        model,
        max_tokens: 8192,
        temperature: 0.2,
        // The system prompt is static per dialect: cache it across requests.
        system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
        messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
        tools: [
          { name: tool.name, description: tool.description, input_schema: req.outputSchema },
        ],
        tool_choice: { type: "tool", name: tool.name },
      };

      let res: Response;
      try {
        res = await fetch(ENDPOINT, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify(body),
          signal: req.signal,
        });
      } catch (e) {
        throw new AiProviderError(`Could not reach Anthropic: ${e instanceof Error ? e.message : String(e)}`);
      }

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new AiProviderError(`Anthropic returned ${res.status}: ${detail.slice(0, 300)}`, res.status);
      }

      const data = (await res.json()) as {
        content?: AnthropicContentBlock[];
        usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number };
      };
      if (data.usage)
        req.onUsage?.({
          inputTokens: data.usage.input_tokens ?? 0,
          outputTokens: data.usage.output_tokens ?? 0,
          cachedTokens: data.usage.cache_read_input_tokens ?? 0,
        });
      const blocks = data.content ?? [];
      const call = blocks.find((b) => b.type === "tool_use" && b.name === tool.name);
      if (call) return JSON.stringify(call.input ?? {});
      const text = blocks
        .filter((b) => b.type === "text")
        .map((b) => b.text ?? "")
        .join("");
      if (!text) throw new AiProviderError("Anthropic returned an empty response.");
      return text;
    },
  };
}
