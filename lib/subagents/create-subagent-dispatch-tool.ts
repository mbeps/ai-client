import {
  isStepCount,
  type LanguageModel,
  readUIMessageStream,
  streamText,
  ToolLoopAgent,
  type ToolSet,
  tool,
  toUIMessageStream,
} from "ai";
import { z } from "zod";
import { DEFAULT_LINKABLE_BUILT_IN_AGENTS } from "@/config/built-in-agents";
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
import type { ToolPermissionMode } from "@/types/tool/approval";

export { filterToolsForAgent, resolveTargetAgent };

const log = getLogger(["app", "subagents", "dispatch"]);

const SCRATCHPAD_TOOL_NAMES = new Set([
  "scratchpad_write",
  "scratchpad_read",
  "scratchpad_list",
]);

/**
 * Parameters for creating the unified `delegate_task` dispatch tool.
 *
 * @author Maruf Bepary
 */
export interface CreateSubagentDispatchToolParams {
  defaultModel: LanguageModel;
  customWorkerModel?: LanguageModel;
  availableTools: ToolSet;
  maxSteps?: number;
  scratchpadContext?: { chatId: string; messageId: string };
  allowedSubagents?: readonly Agent[];
  resolveModelById?: (
    modelId: string,
    reasoningEffort?: string | null,
  ) => Promise<LanguageModel | undefined> | LanguageModel | undefined;
  buildIsolatedTools?: (agent: Agent) => Promise<ToolSet> | ToolSet;
  buildKnowledgebaseTools?: (kbIds: string[]) => Promise<ToolSet> | ToolSet;
  resolveSkillPromptSections?: (
    targetAgent: Agent,
  ) => Promise<string[]> | string[];
  wrapSubagentTools?: (workerTools: ToolSet, targetAgent: Agent) => ToolSet;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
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
    availableTools,
    scratchpadContext,
    allowedSubagents = DEFAULT_LINKABLE_BUILT_IN_AGENTS,
    resolveModelById,
    buildIsolatedTools,
    buildKnowledgebaseTools,
  } = params;

  const availableAgentsDesc =
    allowedSubagents.length > 0
      ? allowedSubagents.map((a) => `${a.name} (id: "${a.id}")`).join(", ")
      : "none";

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

      const selectedModel =
        (targetAgent.modelId &&
          (await (targetAgent.reasoningEffort
            ? resolveModelById?.(
                targetAgent.modelId,
                targetAgent.reasoningEffort,
              )
            : resolveModelById?.(targetAgent.modelId)))) ||
        customWorkerModel ||
        defaultModel;

      const {
        maxSteps: rawMaxSteps,
        scratchpadAccess,
        isolateTools,
      } = targetAgent.guardrails;
      const effectiveMaxSteps = Math.min(Math.max(rawMaxSteps, 1), 30);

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
      const baseFilteredTools = isolateTools
        ? isolatedAgentTools
        : { ...inheritedAvailableTools, ...isolatedAgentTools };

      const targetKbIds = targetAgent.knowledgebaseIds;
      const agentKbTools =
        targetKbIds.length > 0 && buildKnowledgebaseTools
          ? await buildKnowledgebaseTools(targetKbIds)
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
                scratchpadAccess,
              }),
            ).filter(
              ([name]) =>
                !isInternalToolBlocked(name, params.internalToolOverrides),
            ),
          )
        : {};

      const baseFinalWorkerTools = {
        ...baseWorkerTools,
        ...scratchpadTools,
      };

      const workerTools = params.wrapSubagentTools
        ? params.wrapSubagentTools(baseFinalWorkerTools, targetAgent)
        : baseFinalWorkerTools;

      const parentInvocationId = crypto.randomUUID();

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
      const preloadedSkillInstructions = params.resolveSkillPromptSections
        ? await params.resolveSkillPromptSections(targetAgent)
        : undefined;
      const instructions = constructSubagentPrompt({
        isSubagent: true,
        agentRole: workerRoleLabel,
        agent: targetAgent,
        parentInvocationId,
        runId,
        allocatedModel: allocatedModelId,
        scratchpadAccess,
        preloadedSkillInstructions,
      });
      const workerPrompt = `TASK BRIEF:\n${taskBrief}\n\nINPUT DATA:\n${inputData ?? "None provided."}`;

      try {
        const workerAgent = new ToolLoopAgent({
          model: selectedModel,
          instructions,
          tools: workerTools,
          stopWhen: isStepCount(effectiveMaxSteps),
        });

        const streamResult = await workerAgent.stream({
          prompt: workerPrompt,
          abortSignal,
        });

        let lastYieldTime = -Infinity;
        let lastChunk: Record<string, unknown> | null = null;

        // Stream each incremental UI message chunk to the frontend, throttled to 150ms
        for await (const uiChunk of readUIMessageStream({
          stream: toUIMessageStream({
            stream: streamResult.stream,
            tools: workerTools,
            sendReasoning: true,
            sendSources: true,
          }),
        })) {
          lastChunk = uiChunk as unknown as Record<string, unknown>;
          const now = Date.now();
          if (now - lastYieldTime >= 150) {
            lastYieldTime = now;
            yield uiChunk;
          }
        }

        const [
          workerUsageRaw,
          workerFinishReason,
          workerSteps,
          workerResponseMessages,
          workerResponse,
        ] = await Promise.all([
          Promise.resolve(streamResult.totalUsage).catch(() => undefined),
          Promise.resolve(streamResult.finishReason).catch(() => undefined),
          Promise.resolve(streamResult.steps).catch(() => undefined),
          Promise.resolve(streamResult.responseMessages).catch(() => undefined),
          Promise.resolve(streamResult.response).catch(() => undefined),
        ]);

        const fallbackMessages = Array.isArray(workerResponseMessages)
          ? workerResponseMessages
          : workerResponse?.messages;

        let totalUsage = normalizeUsage(workerUsageRaw);
        let finalFinishReason =
          typeof workerFinishReason === "string"
            ? workerFinishReason
            : undefined;

        // Fallback synthesis pass when worker executed steps/tools without emitting text
        if (
          !abortSignal?.aborted &&
          lastChunk &&
          !hasNonEmptyTextPart(lastChunk) &&
          Array.isArray(fallbackMessages) &&
          fallbackMessages.length > 0
        ) {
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
          });

          const baseParts = Array.isArray(lastChunk.parts)
            ? [...lastChunk.parts]
            : [];
          let synthText = "";
          let lastSynthYield = -Infinity;
          for await (const delta of synthResult.textStream) {
            synthText += delta;
            lastChunk = {
              ...lastChunk,
              parts: [
                ...baseParts,
                { type: "text", text: synthText, state: "streaming" },
              ],
            };
            const now = Date.now();
            if (now - lastSynthYield >= 150) {
              lastSynthYield = now;
              yield lastChunk;
            }
          }
          if (synthText.trim()) {
            lastChunk = {
              ...lastChunk,
              parts: [
                ...baseParts,
                { type: "text", text: synthText, state: "done" },
              ],
            };
          }
          const [synthUsageRaw, synthFinish] = await Promise.all([
            Promise.resolve(synthResult.totalUsage).catch(() => undefined),
            Promise.resolve(synthResult.finishReason).catch(() => undefined),
          ]);
          totalUsage = mergeUsage(totalUsage, normalizeUsage(synthUsageRaw));
          if (typeof synthFinish === "string") {
            finalFinishReason = synthFinish;
          }
        }

        if (lastChunk) {
          const stepCount = Array.isArray(workerSteps)
            ? workerSteps.length
            : undefined;
          const finalChunk = {
            ...lastChunk,
            metadata: {
              ...(typeof lastChunk.metadata === "object" && lastChunk.metadata
                ? lastChunk.metadata
                : {}),
              modelId: allocatedModelId,
              durationMs: Date.now() - startTime,
              ...(stepCount !== undefined ? { stepCount } : {}),
              maxSteps: effectiveMaxSteps,
              ...(finalFinishReason ? { finishReason: finalFinishReason } : {}),
              ...(totalUsage ? { usage: totalUsage } : {}),
            },
          };
          yield finalChunk;
        }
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
