import { isStepCount, type ModelMessage, type ToolSet } from "ai";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import type { ResolvedChatProvider } from "@/types/chat/chat-response-types";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { ToolApprovalMap } from "@/types/tool/approval";

/**
 * Configures parameters for primary text streaming invocation.
 *
 * @param params - Target params
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function buildStreamExecutionConfig(params: {
  resolved: ResolvedChatProvider;
  resolvedModelId: string;
  abortSignal: AbortSignal;
  systemPrompt: string;
  finalMessages: ModelMessage[];
  allTools?: ToolSet;
  hasAnyTools: boolean;
  maxSteps: number;
  reasoningEffort?: ReasoningEffort;
  toolApproval?: ToolApprovalMap;
  experimental_toolApprovalSecret?: string | Uint8Array;
}) {
  return {
    model: params.resolved.sdkProvider.chat(params.resolvedModelId),
    headers: params.reasoningEffort
      ? { "x-ai-client-reasoning-effort": params.reasoningEffort }
      : undefined,
    abortSignal: params.abortSignal,
    timeout: EXECUTION_TIMEOUTS.LLM_STREAM,
    instructions: params.systemPrompt,
    messages: params.finalMessages,
    tools: params.allTools,
    stopWhen: params.hasAnyTools ? isStepCount(params.maxSteps) : undefined,
    ...(params.toolApproval ? { toolApproval: params.toolApproval } : {}),
    ...(params.experimental_toolApprovalSecret
      ? {
          experimental_toolApprovalSecret:
            params.experimental_toolApprovalSecret,
        }
      : {}),
  };
}
