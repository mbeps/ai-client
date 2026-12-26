import { isStepCount, type ModelMessage, streamText } from "ai";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import { buildCompletedToolsMessages } from "@/lib/inngest/chat-response/build-completed-tools-messages";
import { consumeModelStream } from "@/lib/inngest/chat-response/chat-stream-consumer";
import { getLogger } from "@/lib/logger";
import type { SynthesisFallbackParams } from "@/types/chat/chat-response-types";

const log = getLogger(["app", "inngest", "chat", "response"]);

/** Runs a synthesis pass when tool execution produced no assistant text. */
export async function runSynthesisFallbackPass(
  params: SynthesisFallbackParams,
): Promise<{ text: string; reasoning: string }> {
  const {
    chatId,
    finalMessages,
    completedTools,
    hasArtifactTool,
    artifactTools,
    resolved,
    resolvedModelId,
    abortController,
    systemPrompt,
    emit,
    toolSourceMap,
    toolApproval,
  } = params;

  log.info(
    "Triggering fallback synthesis pass after tool execution (chatId: {chatId})",
    { chatId },
  );
  const canUseArtifactTool =
    hasArtifactTool && toolApproval?.manage_artifact !== "user-approval";
  const dedupedToolsMap = new Map<string, (typeof completedTools)[number]>();
  for (const tc of completedTools) dedupedToolsMap.set(tc.toolCallId, tc);

  const synthesisMessages: ModelMessage[] = [
    ...finalMessages,
    ...buildCompletedToolsMessages(Array.from(dedupedToolsMap.values())),
    {
      role: "user",
      content:
        "Synthesize all the research and findings above into a comprehensive, high-quality final response for the user. " +
        (canUseArtifactTool
          ? "If the user requested a document, report, table, code, or canvas artifact, you MUST call manage_artifact now to create it."
          : ""),
    },
  ];

  try {
    const synthResult = streamText({
      model: resolved.sdkProvider.chat(resolvedModelId),
      headers: params.reasoningEffort
        ? { "x-ai-client-reasoning-effort": params.reasoningEffort }
        : undefined,
      abortSignal: abortController.signal,
      timeout: EXECUTION_TIMEOUTS.LLM_STREAM,
      instructions: systemPrompt,
      messages: synthesisMessages,
      tools: canUseArtifactTool ? artifactTools : undefined,
      stopWhen: isStepCount(3),
    });
    const synthState = await consumeModelStream(
      synthResult.stream,
      abortController.signal,
      emit,
      toolSourceMap,
      completedTools,
    );
    if (synthState.streamError !== undefined) {
      throw synthState.streamError;
    }
    return {
      text: synthState.accumulatedText,
      reasoning: synthState.accumulatedReasoning,
    };
  } catch (synthErr) {
    log.warn("Synthesis fallback pass encountered error: {error}", {
      error: synthErr instanceof Error ? synthErr.message : String(synthErr),
    });
    return { text: "", reasoning: "" };
  }
}
