import {
  isStepCount,
  type LanguageModel,
  readUIMessageStream,
  streamText,
  ToolLoopAgent,
  type ToolSet,
  tool,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { DEFAULT_LINKABLE_BUILT_IN_AGENTS } from "@/config/built-in-agents";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import { isInternalToolBlocked } from "@/config/tool-approval";
import { getLogger } from "@/lib/logger";
import { constructSubagentPrompt } from "@/lib/subagents/construct-subagent-prompt";
import { getSubagentTools } from "@/lib/subagents/get-subagent-tools";
import { registerScratchpadTools } from "@/lib/subagents/register-subagent-tools";
import {
  createBlockedChunk,
  filterToolsForAgent,
  hasNonEmptyTextPart,
  mergeUsage,
  normalizeUsage,
  resolveTargetAgent,
} from "@/lib/subagents/subagent-dispatch-helpers";
import { sanitizeSubagentOutput } from "@/lib/subagents/subagent-dispatch-tool";
import { SUBAGENT_ROLES } from "@/lib/subagents/subagent-role";
import type { Agent } from "@/types/agent/agent";
import type { CreateSubagentDispatchToolParams } from "@/types/lib/subagents/create-subagent-dispatch-tool";
import type { MessageUsage } from "@/types/message/metadata";

const log = getLogger(["app", "subagents", "dispatch"]);

const DEFAULT_MAX_CONCURRENT_SUBAGENTS = 4;

const SCRATCHPAD_TOOL_NAMES = new Set([
  "scratchpad_write",
  "scratchpad_read",
  "scratchpad_list",
]);

/**
 * Abort-aware counting semaphore capping concurrent subagent executions per turn.
 */
function createConcurrencySemaphore(limit: number) {
  let active = 0;
  const waiters: Array<() => void> = [];

  const release = () => {
    const next = waiters.shift();
    if (next) {
      next();
    } else {
      active = Math.max(0, active - 1);
    }
  };

  const acquire = (abortSignal?: AbortSignal): Promise<() => void> => {
    if (abortSignal?.aborted) {
      return Promise.reject(
        abortSignal.reason instanceof Error
          ? abortSignal.reason
          : new Error("Subagent dispatch aborted"),
      );
    }
    if (active < limit) {
      active++;
      return Promise.resolve(release);
    }

    if (!abortSignal) {
      return new Promise<() => void>((resolve) => {
        waiters.push(() => resolve(release));
      });
    }

    return new Promise<() => void>((resolve, reject) => {
      const onAbort = () => {
        waiters.splice(waiters.indexOf(grant), 1);
        reject(
          abortSignal.reason instanceof Error
            ? abortSignal.reason
            : new Error("Subagent dispatch aborted"),
        );
      };
      const grant = () => {
        abortSignal.removeEventListener("abort", onAbort);
        resolve(release);
      };
      waiters.push(grant);
      abortSignal.addEventListener("abort", onAbort, { once: true });
    });
  };

  return { acquire };
}

/** Parameters for assembling a delegated subagent worker's filtered tool set. */
interface AssembleWorkerToolsParams {
  targetAgent: Agent;
  availableTools: ToolSet;
  buildIsolatedTools?: CreateSubagentDispatchToolParams["buildIsolatedTools"];
  buildKnowledgebaseTools?: CreateSubagentDispatchToolParams["buildKnowledgebaseTools"];
  scratchpadContext?: CreateSubagentDispatchToolParams["scratchpadContext"];
  internalToolOverrides?: CreateSubagentDispatchToolParams["internalToolOverrides"];
  wrapSubagentTools?: CreateSubagentDispatchToolParams["wrapSubagentTools"];
}

/**
 * Assembles the final tool set and role label for a delegated subagent worker.
 *
 * @param params - Worker tool assembly parameters
 * @returns Filtered/wrapped worker tools and display role label
 */
async function assembleWorkerTools({
  targetAgent,
  availableTools,
  buildIsolatedTools,
  buildKnowledgebaseTools,
  scratchpadContext,
  internalToolOverrides,
  wrapSubagentTools,
}: AssembleWorkerToolsParams): Promise<{
  workerTools: ToolSet;
  workerRoleLabel: string;
}> {
  const isolatedAgentTools = buildIsolatedTools
    ? await buildIsolatedTools(targetAgent)
    : filterToolsForAgent(
        availableTools,
        targetAgent.tools,
        targetAgent.knowledgebaseIds,
      );
  const inheritedAvailableTools = buildIsolatedTools
    ? Object.fromEntries(
        Object.entries(availableTools).filter(
          ([name]) => name !== "load_skill",
        ),
      )
    : availableTools;
  const baseFilteredTools = targetAgent.guardrails.isolateTools
    ? isolatedAgentTools
    : { ...inheritedAvailableTools, ...isolatedAgentTools };

  const targetKbIds = targetAgent.knowledgebaseIds;
  const agentKbTools =
    targetKbIds.length > 0 && buildKnowledgebaseTools
      ? await buildKnowledgebaseTools(targetKbIds, targetAgent)
      : {};
  const rawWorkerTools = { ...baseFilteredTools, ...agentKbTools };

  const baseWorkerTools = Object.fromEntries(
    Object.entries(getSubagentTools(rawWorkerTools)).filter(
      ([name]) => !SCRATCHPAD_TOOL_NAMES.has(name),
    ),
  );
  const workerRoleLabel = targetAgent.isBuiltIn
    ? targetAgent.id.replace("builtin:", "")
    : targetAgent.name;

  const scratchpadTools = scratchpadContext
    ? Object.fromEntries(
        Object.entries(
          registerScratchpadTools({
            chatId: scratchpadContext.chatId,
            messageId: scratchpadContext.messageId,
            workerRole: workerRoleLabel,
            scratchpadAccess: targetAgent.guardrails.scratchpadAccess,
          }),
        ).filter(
          ([name]) => !isInternalToolBlocked(name, internalToolOverrides),
        ),
      )
    : {};

  const baseFinalWorkerTools = {
    ...baseWorkerTools,
    ...scratchpadTools,
  };

  const workerTools = wrapSubagentTools
    ? wrapSubagentTools(baseFinalWorkerTools, targetAgent)
    : baseFinalWorkerTools;

  return { workerTools, workerRoleLabel };
}

/** Mutable state accumulated during a subagent synthesis fallback pass. */
interface SubagentSynthesisState {
  lastChunk: UIMessage;
  totalUsage?: MessageUsage;
  finalFinishReason?: string;
}

async function* runSubagentSynthesisFallback(params: {
  selectedModel: LanguageModel;
  instructions: string;
  workerPrompt: string;
  fallbackMessages: NonNullable<Parameters<typeof streamText>[0]["messages"]>;
  abortSignal?: AbortSignal;
  state: SubagentSynthesisState;
}): AsyncGenerator<UIMessage> {
  const {
    selectedModel,
    instructions,
    workerPrompt,
    fallbackMessages,
    abortSignal,
    state,
  } = params;

  const synthResult = streamText({
    model: selectedModel,
    instructions,
    messages: [
      { role: "user", content: workerPrompt },
      ...fallbackMessages,
      {
        role: "user",
        content:
          "You finished tool execution without a final text summary. Provide your final response now following the REPORTING CONTRACT (starting with STATUS: DONE, DONE_WITH_CONCERNS, NEEDS_CONTEXT, or BLOCKED) summarizing all findings and any scratchpad files written.",
      },
    ],
    abortSignal,
    timeout: EXECUTION_TIMEOUTS.LLM_STREAM,
  });

  const baseParts = Array.isArray(state.lastChunk.parts)
    ? [...state.lastChunk.parts]
    : [];
  let synthText = "";
  let lastSynthYield = -Infinity;
  for await (const part of synthResult.stream) {
    if (part.type === "error") {
      throw part.error ?? new Error("Subagent synthesis stream failed");
    }
    if (part.type !== "text-delta" || typeof part.text !== "string") {
      continue;
    }
    synthText += part.text;
    state.lastChunk = {
      ...state.lastChunk,
      parts: [
        ...baseParts,
        { type: "text", text: synthText, state: "streaming" },
      ],
    };
    const now = Date.now();
    if (now - lastSynthYield >= 150) {
      lastSynthYield = now;
      yield state.lastChunk;
    }
  }
  if (abortSignal?.aborted) {
    throw new Error("Subagent synthesis aborted");
  }
  if (synthText.trim()) {
    state.lastChunk = {
      ...state.lastChunk,
      parts: [...baseParts, { type: "text", text: synthText, state: "done" }],
    };
  }
  const [synthUsageRaw, synthFinish] = await Promise.all([
    Promise.resolve(synthResult.usage).catch(() => undefined),
    Promise.resolve(synthResult.finishReason).catch(() => undefined),
  ]);
  state.totalUsage = mergeUsage(
    state.totalUsage,
    normalizeUsage(synthUsageRaw),
  );
  if (typeof synthFinish === "string") {
    state.finalFinishReason = synthFinish;
  }
}

/**
 * Attaches final model, timing, step count, finish reason, and usage metadata to a subagent chunk.
 *
 * @param lastChunk - Final UI message emitted by the subagent
 * @param meta - Execution metadata to merge
 * @returns Updated UI message with merged metadata
 */
function attachFinalSubagentMetadata(
  lastChunk: UIMessage,
  meta: {
    allocatedModelId: string;
    durationMs: number;
    stepCount?: number;
    maxSteps: number;
    finalFinishReason?: string;
    totalUsage?: MessageUsage;
  },
): UIMessage {
  const existingMeta =
    typeof lastChunk.metadata === "object" && lastChunk.metadata
      ? (lastChunk.metadata as Record<string, unknown>)
      : {};
  return {
    ...lastChunk,
    metadata: {
      ...existingMeta,
      modelId: meta.allocatedModelId,
      durationMs: meta.durationMs,
      ...(meta.stepCount !== undefined ? { stepCount: meta.stepCount } : {}),
      maxSteps: meta.maxSteps,
      ...(meta.finalFinishReason
        ? { finishReason: meta.finalFinishReason }
        : {}),
      ...(meta.totalUsage ? { usage: meta.totalUsage } : {}),
    },
  };
}

/**
 * Resolves the language model for a subagent, applying agent-level model or reasoning effort overrides.
 *
 * @param targetAgent - Delegated subagent definition
 * @param defaultModel - Fallback model from the parent turn
 * @param customWorkerModel - Optional explicit worker model override
 * @param resolveModelById - Optional callback to resolve a model ID with reasoning effort
 * @returns Resolved AI SDK `LanguageModel` instance
 */
async function resolveSubagentModel(
  targetAgent: Agent,
  defaultModel: LanguageModel,
  customWorkerModel: LanguageModel | undefined,
  resolveModelById: CreateSubagentDispatchToolParams["resolveModelById"],
): Promise<LanguageModel> {
  const baseModel = customWorkerModel || defaultModel;
  const baseModelId =
    typeof baseModel === "object" && baseModel?.modelId
      ? String(baseModel.modelId)
      : undefined;
  const targetModelId =
    targetAgent.modelId ??
    (targetAgent.reasoningEffort ? baseModelId : undefined);
  if (!targetModelId || !resolveModelById) {
    return baseModel;
  }
  const resolved = targetAgent.reasoningEffort
    ? await resolveModelById(targetModelId, targetAgent.reasoningEffort)
    : await resolveModelById(targetModelId);
  return resolved || baseModel;
}

async function* executeSubagentWorkerRun(params: {
  runId: string;
  targetAgent: Agent;
  selectedModel: LanguageModel;
  taskBrief: string;
  inputData?: string;
  abortSignal?: AbortSignal;
  dispatchParams: CreateSubagentDispatchToolParams;
}): AsyncGenerator<UIMessage> {
  const {
    runId,
    targetAgent,
    selectedModel,
    taskBrief,
    inputData,
    abortSignal,
    dispatchParams,
  } = params;
  const { maxSteps: rawMaxSteps, scratchpadAccess } = targetAgent.guardrails;
  const effectiveMaxSteps = Math.min(Math.max(rawMaxSteps, 1), 30);

  const { workerTools, workerRoleLabel } = await assembleWorkerTools({
    targetAgent,
    availableTools: dispatchParams.availableTools,
    buildIsolatedTools: dispatchParams.buildIsolatedTools,
    buildKnowledgebaseTools: dispatchParams.buildKnowledgebaseTools,
    scratchpadContext: dispatchParams.scratchpadContext,
    internalToolOverrides: dispatchParams.internalToolOverrides,
    wrapSubagentTools: dispatchParams.wrapSubagentTools,
  });

  log.info(
    "Dispatching subagent (agent: {agentId}, role: {role}, runId: {runId})",
    {
      agentId: targetAgent.id,
      role: workerRoleLabel,
      runId,
    },
  );

  const startTime = Date.now();
  const allocatedModelId =
    typeof selectedModel === "object" && selectedModel?.modelId
      ? String(selectedModel.modelId)
      : "worker-model";
  const preloadedSkillInstructions = dispatchParams.resolveSkillPromptSections
    ? await dispatchParams.resolveSkillPromptSections(targetAgent)
    : undefined;
  const instructions = constructSubagentPrompt({
    isSubagent: true,
    agentRole: workerRoleLabel,
    agent: targetAgent,
    scratchpadAccess,
    preloadedSkillInstructions,
  });
  const workerPrompt = `TASK BRIEF:\n${taskBrief}\n\nINPUT DATA:\n${inputData ?? "None provided."}`;

  const workerAgent = new ToolLoopAgent({
    model: selectedModel,
    instructions,
    tools: workerTools,
    stopWhen: isStepCount(effectiveMaxSteps),
  });

  const streamResult = await workerAgent.stream({
    prompt: workerPrompt,
    abortSignal,
    timeout: EXECUTION_TIMEOUTS.LLM_STREAM,
  });

  let lastYieldTime = -Infinity;
  let lastChunk: UIMessage | null = null;

  // Stream each incremental UI message chunk to the frontend, throttled to 150ms
  for await (const uiChunk of readUIMessageStream({
    stream: toUIMessageStream({
      stream: streamResult.stream,
      tools: workerTools,
      sendReasoning: true,
      sendSources: true,
    }),
    terminateOnError: true,
  })) {
    lastChunk = uiChunk;
    const now = Date.now();
    if (now - lastYieldTime >= 150) {
      lastYieldTime = now;
      yield uiChunk;
    }
  }

  if (lastChunk === null) {
    if (!abortSignal?.aborted) {
      yield createBlockedChunk(runId, "Subagent produced no output.");
    }
    return;
  }

  const [
    workerUsageRaw,
    workerFinishReason,
    workerSteps,
    workerResponseMessages,
  ] = await Promise.all([
    Promise.resolve(streamResult.usage).catch(() => undefined),
    Promise.resolve(streamResult.finishReason).catch(() => undefined),
    Promise.resolve(streamResult.steps).catch(() => undefined),
    Promise.resolve(streamResult.responseMessages).catch(() => undefined),
  ]);

  const synthState: SubagentSynthesisState = {
    lastChunk,
    totalUsage: normalizeUsage(workerUsageRaw),
    finalFinishReason:
      typeof workerFinishReason === "string" ? workerFinishReason : undefined,
  };

  // Fallback synthesis pass when worker executed steps/tools without emitting text
  if (
    !abortSignal?.aborted &&
    !hasNonEmptyTextPart(lastChunk) &&
    Array.isArray(workerResponseMessages) &&
    workerResponseMessages.length > 0
  ) {
    yield* runSubagentSynthesisFallback({
      selectedModel,
      instructions,
      workerPrompt,
      fallbackMessages: workerResponseMessages,
      abortSignal,
      state: synthState,
    });
  }

  const stepCount = Array.isArray(workerSteps) ? workerSteps.length : undefined;
  yield attachFinalSubagentMetadata(synthState.lastChunk, {
    allocatedModelId,
    durationMs: Date.now() - startTime,
    stepCount,
    maxSteps: effectiveMaxSteps,
    finalFinishReason: synthState.finalFinishReason,
    totalUsage: synthState.totalUsage,
  });
}

/**
 * Creates the `delegate_task` tool for the orchestrator agent.
 * Resolves the target subagent against `allowedSubagents`, enforces its guardrails
 * (`maxSteps`, `scratchpadAccess`, `isolateTools`, `modelId`), streams UI chunks,
 * and returns a bounded summary via `toModelOutput`.
 *
 * @param params - Dispatch tool configuration
 * @returns Configured AI SDK tool
 * @author Maruf Bepary
 */
export function createSubagentDispatchTool(
  params: CreateSubagentDispatchToolParams,
) {
  const {
    defaultModel,
    customWorkerModel,
    allowedSubagents = DEFAULT_LINKABLE_BUILT_IN_AGENTS,
    resolveModelById,
  } = params;

  const availableAgentsDesc =
    allowedSubagents.length > 0
      ? allowedSubagents.map((a) => `${a.name} (id: "${a.id}")`).join(", ")
      : "none";

  const semaphore = createConcurrencySemaphore(
    params.maxConcurrentSubagents ?? DEFAULT_MAX_CONCURRENT_SUBAGENTS,
  );

  return tool({
    description:
      "Delegates an isolated, complex, or context-heavy task to a specialized worker subagent. " +
      "Use this for deep document analysis, comprehensive planning, code review, or multi-step exploration. " +
      "The subagent operates in an isolated context and has access to scratchpad tools to persist notes. " +
      "Do NOT use this for trivial single-turn questions.",
    inputSchema: z.object({
      agent: z
        .string()
        .optional()
        .describe(
          `Target subagent ID or exact name. Available subagents: ${availableAgentsDesc}. Always pass the target subagent's ID or name here when delegating to a custom subagent.`,
        ),
      role: z
        .enum(SUBAGENT_ROLES)
        .optional()
        .describe(
          "Optional built-in role alias ('researcher', 'planner', 'reviewer', or 'worker'). Only use when delegating to a built-in role agent; for custom subagents, pass their ID or name in 'agent'.",
        ),
      taskBrief: z
        .string()
        .describe(
          "Complete, self-contained requirements and instructions for the task.",
        ),
      inputData: z
        .string()
        .optional()
        .describe(
          "Optional context pointers, specific queries, or references to scratchpad files.",
        ),
    }),
    execute: async function* (
      { agent, role, taskBrief, inputData },
      { abortSignal },
    ) {
      const runId = crypto.randomUUID();
      const targetAgent = resolveTargetAgent(allowedSubagents, agent, role);

      if (!targetAgent) {
        const availableList = allowedSubagents
          .map((a) => `${a.name} (${a.id})`)
          .join(", ");
        yield createBlockedChunk(
          runId,
          `Requested subagent "${agent ?? role ?? "none"}" is not linked or available. Available subagents: ${availableList || "none"}.`,
        );
        return;
      }

      const selectedModel = await resolveSubagentModel(
        targetAgent,
        defaultModel,
        customWorkerModel,
        resolveModelById,
      );

      const releaseSlot = await semaphore.acquire(abortSignal);
      try {
        yield* executeSubagentWorkerRun({
          runId,
          targetAgent,
          selectedModel,
          taskBrief,
          inputData,
          abortSignal,
          dispatchParams: params,
        });
      } catch (err) {
        if (abortSignal?.aborted) {
          throw err;
        }
        log.error(
          "Subagent execution failed (agent: {agentId}, runId: {runId})",
          {
            agentId: targetAgent.id,
            runId,
            error: err instanceof Error ? err.message : String(err),
          },
        );
        const errorMessage =
          err instanceof Error ? err.message : "Subagent worker failed";
        yield createBlockedChunk(
          runId,
          `Worker execution failed: ${errorMessage}`,
        );
      } finally {
        releaseSlot();
      }
    },
    toModelOutput: ({ output }: { output: unknown }) => {
      return {
        type: "text",
        value: sanitizeSubagentOutput(output),
      };
    },
  });
}
