import { AiConfigError } from "./types";

/**
 * Decides which provider to use from environment variables. Pure, so it can be
 * unit-tested; `index.ts` turns the result into a provider instance.
 *
 *  - MOCK_AI=1 forces the offline mock.
 *  - AI_PROVIDER picks anthropic | gemini; if unset, whichever key is present.
 *  - In development with no key at all, falls back to the mock so the app works
 *    out of the box. Production without a key is a configuration error.
 */

export type ProviderConfig =
  | { kind: "mock"; reason: "forced" | "no-key-dev" }
  | { kind: "anthropic"; apiKey: string; model?: string }
  | { kind: "gemini"; apiKey: string; model?: string };

type Env = Record<string, string | undefined>;

const truthy = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

export function resolveProviderConfig(env: Env): ProviderConfig {
  if (truthy(env.MOCK_AI)) return { kind: "mock", reason: "forced" };

  const model = env.AI_MODEL?.trim() || undefined;
  const anthropicKey = env.ANTHROPIC_API_KEY?.trim();
  const geminiKey = env.GEMINI_API_KEY?.trim();
  const requested = env.AI_PROVIDER?.trim().toLowerCase();

  const provider = requested || (anthropicKey ? "anthropic" : geminiKey ? "gemini" : "");

  if (provider === "anthropic" && anthropicKey) return { kind: "anthropic", apiKey: anthropicKey, model };
  if (provider === "gemini" && geminiKey) return { kind: "gemini", apiKey: geminiKey, model };

  if (provider && provider !== "anthropic" && provider !== "gemini")
    throw new AiConfigError(`Unknown AI_PROVIDER "${provider}". Use "anthropic" or "gemini".`);

  if (env.NODE_ENV !== "production") return { kind: "mock", reason: "no-key-dev" };

  throw new AiConfigError(
    provider
      ? `AI_PROVIDER is "${provider}" but its API key is not set.`
      : "AI is not configured: set ANTHROPIC_API_KEY or GEMINI_API_KEY, or MOCK_AI=1.",
  );
}
