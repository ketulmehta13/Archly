import { z } from "zod";
import { checkQuery } from "@/core/query/check";
import { schemaToText } from "@/core/schema/describe";
import { DIALECT_LABEL } from "@/core/schema/dialects";
import type { Dialect, Schema } from "@/core/schema/types";
import { logUsage } from "./draft";
import { extractJson } from "./json";
import type { AiProvider, ChatTurn, TokenUsage } from "./types";

/**
 * "Ask the schema": a natural-language question becomes one read-only SQL
 * query written against the actual schema. The answer is checked statically
 * (single SELECT, known tables and columns) and problems go back to the model
 * once. The SQL is shown to the user, never executed.
 */

export const askResponseSchema = z.object({
  sql: z.string().max(20_000),
  explanation: z.string().max(4_000),
});
export type AskAnswer = z.infer<typeof askResponseSchema>;

export type AskResult =
  | ({ ok: true; attempts: number; usage: TokenUsage } & AskAnswer)
  | {
      ok: false;
      error: string;
      problems: string[];
      attempts: number;
      usage: TokenUsage;
    };

export function buildAskSystemPrompt(dialect: Dialect): string {
  return `You are DraftDB's query assistant. You answer questions about a ${DIALECT_LABEL[dialect]} database by writing ONE SQL query against the schema you are given.

Rules:
  - Output ONLY a JSON object {"sql": string, "explanation": string}.
  - "sql" is a single read-only statement (SELECT, or WITH ... SELECT) in ${DIALECT_LABEL[dialect]} syntax, formatted over several lines, ending with a semicolon.
  - Use only tables and columns that exist in the schema. Join along the listed relations. Qualify columns with table aliases when more than one table is involved.
  - Prefer explicit column lists over SELECT * unless the question asks for whole rows. Add ORDER BY and LIMIT when the question implies "top", "latest" or "first".
  - If the question cannot be answered from the schema, return the closest useful query and say what is missing in "explanation".
  - "explanation" is one or two short sentences in plain English.`;
}

let cachedJsonSchema: Record<string, unknown> | undefined;
function askJsonSchema(): Record<string, unknown> {
  if (!cachedJsonSchema) {
    const { $schema: _drop, ...rest } = z.toJSONSchema(askResponseSchema) as Record<string, unknown>;
    void _drop;
    cachedJsonSchema = rest;
  }
  return cachedJsonSchema;
}

export async function askSchema(input: {
  provider: AiProvider;
  schema: Schema;
  question: string;
  maxRetries?: number;
  signal?: AbortSignal;
}): Promise<AskResult> {
  const { provider, schema, question } = input;
  const maxRetries = input.maxRetries ?? 1;
  const usage: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
  };
  const onUsage = (u: TokenUsage) => {
    usage.inputTokens += u.inputTokens;
    usage.outputTokens += u.outputTokens;
    usage.cachedTokens = (usage.cachedTokens ?? 0) + (u.cachedTokens ?? 0);
  };
  let messages: ChatTurn[] = [
    {
      role: "user",
      content: `Schema:\n${schemaToText(schema)}\n\nQuestion: ${question}`,
    },
  ];
  let problems: string[] = [];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const raw = await provider.complete({
      system: buildAskSystemPrompt(schema.dialect),
      messages,
      outputSchema: askJsonSchema(),
      context: { schema, request: question, attempt, task: "ask" },
      signal: input.signal,
      onUsage,
    });
    const json = extractJson(raw);
    const parsed = json.ok ? askResponseSchema.safeParse(json.value) : null;
    if (!parsed?.success) problems = ['Return only a JSON object {"sql": string, "explanation": string}.'];
    else {
      problems = checkQuery(schema, parsed.data.sql);
      if (problems.length === 0) {
        logUsage(provider, "ask", true, attempt + 1, usage);
        return {
          ok: true,
          sql: parsed.data.sql.trim(),
          explanation: parsed.data.explanation.trim(),
          attempts: attempt + 1,
          usage,
        };
      }
    }
    messages = [
      ...messages,
      { role: "assistant", content: raw },
      {
        role: "user",
        content: `That answer has problems:\n- ${problems.join("\n- ")}\n\nReturn the corrected JSON object.`,
      },
    ];
  }

  logUsage(provider, "ask", false, maxRetries + 1, usage);
  return {
    ok: false,
    error: "The AI could not write a valid query for this schema.",
    problems,
    attempts: maxRetries + 1,
    usage,
  };
}
