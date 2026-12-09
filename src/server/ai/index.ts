import "server-only";
import { createAnthropicProvider } from "./anthropic";
import { resolveProviderConfig } from "./config";
import { createGeminiProvider } from "./gemini";
import { createMockProvider } from "./mock";
import type { AiProvider } from "./types";

export { draftWithRetry } from "./draft";
export type { DraftResult } from "./draft";
export { AiConfigError, AiProviderError } from "./types";
export type { ChatTurn } from "./types";

/** The configured provider. Keys never leave the server. */
export function getProvider(env: Record<string, string | undefined> = process.env): AiProvider {
  const config = resolveProviderConfig(env);
  switch (config.kind) {
    case "mock":
      return createMockProvider();
    case "anthropic":
      return createAnthropicProvider(config.apiKey, config.model);
    case "gemini":
      return createGeminiProvider(config.apiKey, config.model);
  }
}
