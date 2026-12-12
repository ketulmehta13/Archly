import type { ModuleId } from "@/core/modules/common";
import type { Schema } from "@/core/schema/types";
import type { Spec } from "@/core/spec/types";

/**
 * Provider-agnostic LLM interface. A provider turns a system prompt plus a
 * conversation into raw text that should contain `{ reply, ops }` JSON;
 * parsing and validation happen in `draft.ts`, never in a provider.
 */

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  system: string;
  messages: ChatTurn[];
  /** JSON Schema of the expected output, for providers with structured output. */
  outputSchema: Record<string, unknown>;
  /** Structured view of the request. Only the offline mock provider reads it. */
  context: {
    schema: Schema;
    request: string;
    attempt: number;
    task?: "draft" | "ask";
    /** Set for a module agent's draft (requirements, backend, frontend, design). */
    module?: ModuleId;
    spec?: Spec;
    /** The app's requirements, sent with a database draft. */
    requirements?: Spec["requirements"];
  };
  signal?: AbortSignal;
  /** Called by providers that report token usage, once per completion. */
  onUsage?: (usage: TokenUsage) => void;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  /** Prompt tokens served from cache, when the provider reports it. */
  cachedTokens?: number;
}

export interface AiProvider {
  readonly name: "anthropic" | "gemini" | "mock";
  readonly model: string;
  complete(req: CompletionRequest): Promise<string>;
}

/** The provider call itself failed (network, HTTP error, empty response). */
export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

/** The server is not configured for AI (no key, unknown provider). */
export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigError";
  }
}
