import type { ModelMessage, ToolSet } from "ai";
import type { resolveProvider } from "@/lib/chat/resolve-provider";
import type { Agent } from "@/types/agent/agent";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillSummary } from "@/types/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";
import type {
  PendingApproval,
  ToolApprovalMap,
  ToolPermissionMode,
} from "@/types/tool/approval";
import type { CompletedToolRecord } from "@/types/tool/completed-tool-record";
import type { UiTemplateSummary } from "@/types/ui-template/ui-template";

export type ResolvedChatProvider = Awaited<
  ReturnType<typeof resolveProvider>
> & { contextWindow?: number };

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
  mcpTools: ToolSet;
  subagentMcpTools?: ToolSet;
  toolSourceMap?: Record<string, string>;
  toolServerIdMap?: Record<string, string>;
  selectedTools?: string[];
  ctx: {
    chatRow?: {
      id: string;
      projectId?: string | null;
      agentId?: string | null;
      knowledgebaseId?: string | null;
      workflowId?: string | null;
    };
    agentRow?: {
      id?: string;
      subagentIds?: string[];
    } | null;
    projectRow?: {
      subagentIds?: string[];
      memoryEnabled?: boolean;
      autoSaveMemory?: boolean;
    } | null;
    activeKbIds?: string[];
    configKbIds?: string[];
    kbIsReady?: boolean;
    availableSkills: SkillSummary[];
    userSkills?: SkillRow[];
    linkedSubagents?: Agent[];
    availableUiTemplates?: UiTemplateSummary[];
  };
  fileAttachments: Array<{ name: string; key: string; type?: string }>;
  isMemoryEnabled: boolean;
  subagentsEnabled?: boolean;
  resolved: ResolvedChatProvider;
  resolvedModelId: string;
  workerResolved: ResolvedChatProvider | null;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  preUnlockedToolNames?: ReadonlySet<string>;
  isInteractiveUiEnabled?: boolean;
  wrapSubagentTools?: (workerTools: ToolSet, targetAgent: Agent) => ToolSet;
}

/**
 * Represents orchestrator tool set result.
 *
 * @author Maruf Bepary
 */
export interface OrchestratorToolSetResult {
  orchestratorActiveTools: ToolSet;
  subagentDispatchTools: ToolSet;
  allTools?: ToolSet;
  hasAnyTools: boolean;
  hasKbTool: boolean;
  hasArtifactTool: boolean;
  artifactTools: ToolSet;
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
  artifactTools: ToolSet;
  resolved: ResolvedChatProvider;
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
  streamError?: unknown;
}
