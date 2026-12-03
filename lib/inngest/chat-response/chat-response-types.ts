import type { ModelMessage } from "ai";
import type { ChatStreamEvent } from "@/lib/inngest/chat-channel";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { Agent } from "@/types/agent/agent";
import type {
  PendingApproval,
  ToolApprovalMap,
  ToolPermissionMode,
} from "@/types/tool/approval";
import type { CompletedToolRecord } from "@/types/tool/completed-tool-record";

export type { CompletedToolRecord };

/**
 * Represents build orchestrator tool set params.
 *
 * @author Maruf Bepary
 */
export interface BuildOrchestratorToolSetParams {
  userId: string;
  chatId: string;
  assistantMessageId: string;
  isToolCallingModel: boolean;
  mcpTools: Record<string, any>;
  subagentMcpTools?: Record<string, any>;
  toolSourceMap?: Record<string, string>;
  toolServerIdMap?: Record<string, string>;
  selectedTools?: string[];
  ctx: {
    chatRow?: {
      id: string;
      projectId?: string | null;
      agentId?: string | null;
      assistantId?: string | null;
      knowledgebaseId?: string | null;
      workflowId?: string | null;
    };
    agentRow?: {
      id?: string;
      subagentIds?: string[];
    } | null;
    projectRow?: {
      subagentIds?: string[];
    } | null;
    activeKbIds?: string[];
    activeKbId?: string | null;
    kbIsReady?: boolean;
    availableSkills: any[];
    linkedSubagents?: Agent[];
  };
  fileAttachments: Array<{ name: string; key: string; type?: string }>;
  isMemoryEnabled: boolean;
  subagentsEnabled?: boolean;
  resolved: any;
  resolvedModelId: string;
  workerResolved: any;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  preUnlockedToolNames?: ReadonlySet<string>;
  wrapSubagentTools?: (
    workerTools: Record<string, any>,
    targetAgent: Agent,
  ) => Record<string, any>;
}

/**
 * Represents orchestrator tool set result.
 *
 * @author Maruf Bepary
 */
export interface OrchestratorToolSetResult {
  orchestratorActiveTools: Record<string, any>;
  subagentDispatchTools: Record<string, any>;
  allTools?: Record<string, any>;
  hasAnyTools: boolean;
  hasKbTool: boolean;
  hasArtifactTool: boolean;
  artifactTools: Record<string, any>;
  isSubagentDelegationEnabled: boolean;
}

/**
 * Represents synthesis fallback params.
 *
 * @author Maruf Bepary
 */
export interface SynthesisFallbackParams {
  chatId: string;
  finalMessages: ModelMessage[];
  completedTools: CompletedToolRecord[];
  hasArtifactTool: boolean;
  artifactTools: Record<string, any>;
  resolved: any;
  resolvedModelId: string;
  abortController: AbortController;
  systemPrompt: string;
  emit: (data: ChatStreamEvent) => Promise<void>;
  toolSourceMap: Record<string, string>;
  reasoningEffort?: ReasoningEffort;
  toolApproval?: ToolApprovalMap;
}

/**
 * Represents consume model stream result.
 *
 * @author Maruf Bepary
 */
export interface ConsumeModelStreamResult {
  accumulatedText: string;
  accumulatedReasoning: string;
  aborted: boolean;
  pendingApprovals: PendingApproval[];
}
