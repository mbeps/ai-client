import type { LanguageModel, ToolSet } from "ai";
import type { Agent } from "@/types/agent/agent";
import type { ToolPermissionMode } from "@/types/tool/approval";

/**
 * Parameters for creating the unified `delegate_task` dispatch tool.
 *
 * @author Maruf Bepary
 */
export interface CreateSubagentDispatchToolParams {
  defaultModel: LanguageModel;
  customWorkerModel?: LanguageModel;
  availableTools: ToolSet;
  scratchpadContext?: { chatId: string; messageId: string };
  allowedSubagents?: readonly Agent[];
  resolveModelById?: (
    modelId: string,
    reasoningEffort?: string | null,
  ) => Promise<LanguageModel | undefined> | LanguageModel | undefined;
  buildIsolatedTools?: (agent: Agent) => Promise<ToolSet> | ToolSet;
  buildKnowledgebaseTools?: (
    kbIds: string[],
    targetAgent: Agent,
  ) => Promise<ToolSet> | ToolSet;
  resolveSkillPromptSections?: (
    targetAgent: Agent,
  ) => Promise<string[]> | string[];
  wrapSubagentTools?: (workerTools: ToolSet, targetAgent: Agent) => ToolSet;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  maxConcurrentSubagents?: number;
}
