import { z } from "zod";
import { MODULE_AGENTS } from "@/core/modules/agents";
import type { ModuleAgent } from "@/core/modules/agents";
import { MODULE_LABEL } from "@/core/modules/common";
import type { ModuleId } from "@/core/modules/common";
import { formatIssuesForLlm } from "@/core/ops/issues";
import type { OpError, OpWarning } from "@/core/ops/issues";
import { applySpecOps, opKindsOf, parseSpecOps } from "@/core/ops/spec";
import type { SpecOp } from "@/core/ops/spec";
import type { Spec } from "@/core/spec/types";
import type { AttemptLog } from "./draft";
import { DEFAULT_MAX_RETRIES, logUsage } from "./draft";
import { extractJson } from "./json";
import type { AiProvider, ChatTurn, TokenUsage } from "./types";

/**
 * The drafting loop of a module agent (requirements, backend, frontend,
 * design): same contract as the schema drafter. The model returns
 * `{ reply, ops }`; the ops must belong to the agent's module (anything else
 * is rejected as OUT_OF_SCOPE) and must apply cleanly to the current spec.
 * Errors go back to the model verbatim, up to `maxRetries` times. Nothing is
 * applied here.
 */

export interface ModuleDraftRequest {
  provider: AiProvider;
  module: ModuleId;
  spec: Spec;
  request: string;
  history?: ChatTurn[];
  /** Admin override of the agent's instructions (prompt manager). */
  instructions?: string;
  maxRetries?: number;
  signal?: AbortSignal;
}

export type ModuleDraftResult =
  | { ok: true; reply: string; ops: SpecOp[]; warnings: OpWarning[]; attempts: AttemptLog[]; usage: TokenUsage }
  | { ok: false; reply?: string; errors: OpError[]; attempts: AttemptLog[]; usage: TokenUsage };

const responseSchema = z.object({ reply: z.string().max(4000), ops: z.array(z.unknown()) });

export function moduleSystemPrompt(module: ModuleId, agent: ModuleAgent, instructions?: string): string {
  const label = MODULE_LABEL[module];
  return `You are Archly's ${label} agent, ${agent.role}. You edit ONLY the ${label} part of an app blueprint by proposing a list of operations ("ops"). The user reviews your ops before anything is applied. Other parts of the blueprint may be shown to you as read-only context: never try to change them.

Respond with ONLY a JSON object, no prose outside it:
{"reply": "<1-3 sentences explaining what you changed and why, or answering the question>", "ops": [ ...ops ]}

Rules:
  - Make the smallest set of ops that fully satisfies the request. Do not rewrite unrelated items.
  - If the request is a question or is unclear, answer or ask in "reply" and return "ops": [].
  - If the request belongs to another part of the blueprint, say so in "reply" and return "ops": [].
  - Every op is validated against the current blueprint. If validation fails you will receive the errors: fix them and return the complete corrected {"reply","ops"} for the ORIGINAL request, relative to the unchanged current state.
${instructions ? `\nAdditional instructions:\n${instructions}\n` : ""}
${agent.reference}

${agent.example}`;
}

export function moduleJsonSchema(module: ModuleId): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      reply: { type: "string" },
      ops: {
        type: "array",
        items: { type: "object", properties: { op: { type: "string", enum: [...opKindsOf(module)] } }, required: ["op"] },
      },
    },
    required: ["reply", "ops"],
  };
}

export async function draftModule(input: ModuleDraftRequest): Promise<ModuleDraftResult> {
  const { provider, module, spec, request } = input;
  const agent = MODULE_AGENTS[module];
  if (!agent) throw new Error(`No AI agent for the ${module} module.`);
  const maxRetries = input.maxRetries ?? DEFAULT_MAX_RETRIES;
  const system = moduleSystemPrompt(module, agent, input.instructions);
  const outputSchema = moduleJsonSchema(module);
  let messages: ChatTurn[] = [
    ...(input.history ?? []),
    { role: "user", content: `${agent.context(spec)}\n\nRequest: ${request}` },
  ];
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  const onUsage = (u: TokenUsage) => {
    usage.inputTokens += u.inputTokens;
    usage.outputTokens += u.outputTokens;
    usage.cachedTokens = (usage.cachedTokens ?? 0) + (u.cachedTokens ?? 0);
  };
  const attempts: AttemptLog[] = [];
  let lastErrors: OpError[] = [];
  let lastReply: string | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const raw = await provider.complete({
      system,
      messages,
      outputSchema,
      context: { schema: spec.database, request, attempt, module, spec },
      signal: input.signal,
      onUsage,
    });

    const json = extractJson(raw);
    if (!json.ok) {
      lastErrors = [{ opIndex: -1, path: "(root)", code: "INVALID_SHAPE", message: json.error }];
    } else {
      const shape = responseSchema.safeParse(json.value);
      if (!shape.success) {
        lastErrors = [
          { opIndex: -1, path: "(root)", code: "INVALID_SHAPE", message: 'Return {"reply": string, "ops": Op[]}.' },
        ];
      } else {
        lastReply = shape.data.reply;
        const parsed = parseSpecOps(shape.data.ops, [module]);
        if (parsed.ok) {
          const applied = applySpecOps(spec, parsed.ops);
          if (applied.ok) {
            attempts.push({ attempt, ok: true });
            logUsage(provider, `draft:${module}`, true, attempts.length, usage);
            return { ok: true, reply: shape.data.reply, ops: parsed.ops, warnings: applied.warnings, attempts, usage };
          }
          lastErrors = applied.errors;
        } else lastErrors = parsed.errors;
      }
    }

    const problems = formatIssuesForLlm(lastErrors);
    attempts.push({ attempt, ok: false, problems });
    messages = [
      ...messages,
      { role: "assistant", content: raw },
      {
        role: "user",
        content: `Your previous response could not be applied:\n${problems}\n\nReturn the corrected complete JSON object {"reply","ops"} for the original request. The current state is unchanged.`,
      },
    ];
  }

  logUsage(provider, `draft:${module}`, false, attempts.length, usage);
  return { ok: false, reply: lastReply, errors: lastErrors, attempts, usage };
}
