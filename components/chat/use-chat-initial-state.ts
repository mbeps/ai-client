import { useMemo } from "react";
import { LINKABLE_BUILT_IN_AGENT_IDS } from "@/config/built-in-agents";
import { DEFAULT_ENABLED_TOOLS } from "@/config/tools";
import { extractServerIdsFromTools } from "@/lib/chat/extract-server-ids-from-tools";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { reconstructThread } from "@/lib/chat/reconstruct-thread";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { Agent } from "@/types/agent/agent";
import type { Chat } from "@/types/chat/chat";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Message } from "@/types/message/message";
import type { Project } from "@/types/project/project";
import type { ApprovalMode } from "@/types/tool/approval";
import type { UserSettingsRow } from "@/types/user/user-settings-row";

interface ThreadInitialMetadata {
  modelId: string | undefined;
  reasoningEffort: ReasoningEffort | undefined;
  approvalMode: ApprovalMode | undefined;
  lastUserMeta: ReturnType<typeof parseMessageMetadata> | undefined;
}

function extractThreadInitialMetadata(
  thread: Message[],
): ThreadInitialMetadata {
  let modelId: string | undefined;
  let reasoningEffort: ReasoningEffort | undefined;
  let approvalMode: ApprovalMode | undefined;
  let lastUserMeta: ReturnType<typeof parseMessageMetadata> | undefined;
  let foundLastUser = false;

  for (let i = thread.length - 1; i >= 0; i--) {
    const msg = thread[i];
    if (msg.role !== "user") continue;

    const meta = msg.metadata ? parseMessageMetadata(msg.metadata) : undefined;
    if (!foundLastUser) {
      lastUserMeta = meta;
      foundLastUser = true;
    }
    if (!meta) continue;

    if (!modelId && meta.modelId) modelId = meta.modelId;
    if (!reasoningEffort && meta.reasoningEffort) {
      reasoningEffort = meta.reasoningEffort;
    }
    if (!approvalMode && meta.approvalMode) approvalMode = meta.approvalMode;
    if (modelId && reasoningEffort && approvalMode) break;
  }

  return { modelId, reasoningEffort, approvalMode, lastUserMeta };
}

function resolveInitialSubagents(
  lastUserMeta: ReturnType<typeof parseMessageMetadata> | undefined,
  currentProject?: Project,
  currentAssistant?: Agent,
): {
  initialSubagentsEnabled: boolean;
  initialSubagentModelId: string | undefined;
  initialSubagentIds: string[];
} {
  const hasEntitySubagents =
    Boolean(currentAssistant?.subagentIds?.length) ||
    Boolean(currentProject?.subagentIds?.length);

  const initialSubagentsEnabled =
    lastUserMeta?.subagentsEnabled !== undefined
      ? lastUserMeta.subagentsEnabled
      : hasEntitySubagents;

  const initialSubagentModelId =
    lastUserMeta?.subagentsEnabled !== undefined
      ? lastUserMeta.subagentModelId
      : undefined;

  const initialSubagentIds =
    lastUserMeta?.subagentIds !== undefined
      ? lastUserMeta.subagentIds
      : currentAssistant?.subagentIds?.length
        ? [...currentAssistant.subagentIds]
        : currentProject?.subagentIds?.length
          ? [...currentProject.subagentIds]
          : [...LINKABLE_BUILT_IN_AGENT_IDS];

  return {
    initialSubagentsEnabled,
    initialSubagentModelId,
    initialSubagentIds,
  };
}

function resolveInitialTools(
  currentProject?: Project,
  currentAssistant?: Agent,
  mcpServers?: McpServer[],
): {
  initialServerIds: string[];
  initialSelectedTools: string[];
} {
  const configuredTools =
    currentAssistant?.tools ?? currentProject?.tools ?? undefined;

  if (Array.isArray(configuredTools)) {
    return {
      initialServerIds: extractServerIdsFromTools(configuredTools),
      initialSelectedTools: configuredTools.filter((t) => t.includes(":tool:")),
    };
  }

  const alwaysOnServers = (mcpServers ?? []).filter(
    (s) => s.enabled && s.alwaysOn,
  );
  return {
    initialServerIds: alwaysOnServers.map((s) => s.id),
    initialSelectedTools: [
      ...DEFAULT_ENABLED_TOOLS,
      ...alwaysOnServers.map((s) => `${s.id}:tool:*`),
    ],
  };
}

function resolveInitialKbIds(
  chat?: Chat,
  currentProject?: Project,
  currentAssistant?: Agent,
): string[] {
  const primaryKbId = chat?.knowledgebaseId ?? currentProject?.knowledgebaseId;
  const agentKbIds = currentAssistant?.knowledgebaseIds ?? [];
  return Array.from(
    new Set([...(primaryKbId ? [primaryKbId] : []), ...agentKbIds]),
  );
}

function resolveInitialSkillIds(
  currentAssistant?: Agent,
  currentProject?: Project,
): string[] {
  const source = currentAssistant ?? currentProject;
  return source?.skillMode === "specific" ? (source.skillIds ?? []) : [];
}

/**
 * Resolves initial reasoning effort from the thread's last user message or defaults to 'medium'.
 */
export function resolveInitialReasoningEffort(
  thread: Message[],
): ReasoningEffort {
  return extractThreadInitialMetadata(thread).reasoningEffort ?? "medium";
}

/**
 * Represents initial chat config.
 */
export interface InitialChatConfig {
  initialModelId: string | undefined;
  initialSubagentsEnabled: boolean;
  initialSubagentModelId: string | undefined;
  initialSubagentIds: string[];
  initialReasoningEffort: ReasoningEffort;
  initialServerIds: string[];
  initialSelectedTools: string[];
  initialKbIds: string[];
  initialSkillIds: string[];
  initialApprovalMode: ApprovalMode;
}

/**
 * Resolves initial chat config in a single reverse pass over the thread.
 */
export function resolveInitialChatConfig(
  thread: Message[],
  currentProject: Project | undefined,
  currentAssistant: Agent | undefined,
  userSettings: UserSettingsRow | null,
  chat: Chat | undefined,
  mcpServers?: McpServer[],
): InitialChatConfig {
  const threadMeta = extractThreadInitialMetadata(thread);
  const {
    initialSubagentsEnabled,
    initialSubagentModelId,
    initialSubagentIds,
  } = resolveInitialSubagents(
    threadMeta.lastUserMeta,
    currentProject,
    currentAssistant,
  );
  const { initialServerIds, initialSelectedTools } = resolveInitialTools(
    currentProject,
    currentAssistant,
    mcpServers,
  );

  return {
    initialModelId:
      threadMeta.modelId ??
      currentAssistant?.modelId ??
      (userSettings?.defaultChatModelId || undefined),
    initialSubagentsEnabled,
    initialSubagentModelId,
    initialSubagentIds,
    initialReasoningEffort: threadMeta.reasoningEffort ?? "medium",
    initialServerIds,
    initialSelectedTools,
    initialKbIds: resolveInitialKbIds(chat, currentProject, currentAssistant),
    initialSkillIds: resolveInitialSkillIds(currentAssistant, currentProject),
    initialApprovalMode:
      threadMeta.approvalMode ??
      (userSettings?.defaultAutoApprove ? "auto" : "ask"),
  };
}

/**
 * Memoized hook resolving initial composer selections from thread, project, assistant, and settings.
 */
export function useChatInitialSelections(
  thread: Message[],
  currentProject: Project | undefined,
  currentAssistant: Agent | undefined,
  userSettings: UserSettingsRow | null,
  chat: Chat | undefined,
  mcpServers?: McpServer[],
) {
  return useMemo(
    () =>
      resolveInitialChatConfig(
        thread,
        currentProject,
        currentAssistant,
        userSettings,
        chat,
        mcpServers,
      ),
    [thread, currentProject, currentAssistant, userSettings, chat, mcpServers],
  );
}

/**
 * Reconstructs the linear message thread from a message map and leaf ID.
 */
export function resolveThread(
  messages: Record<string, Message> | undefined,
  currentLeafId: string | null | undefined,
): Message[] {
  if (!messages || !currentLeafId) return [];
  return reconstructThread(messages, currentLeafId);
}

/**
 * Resolves the active chat prioritizing hydrated store state over pre-fetched chat.
 * Once hydrated, returns the store entry directly so deleting the last message or
 * deleting the chat never resurrects stale SSR data.
 */
export function resolveActiveChat(
  storeChat: Chat | undefined,
  initialChat: Chat | undefined,
  chatId: string,
  hasHydrated = false,
): Chat | undefined {
  if (hasHydrated) {
    return storeChat;
  }
  if (storeChat && Object.keys(storeChat.messages).length > 0) {
    return storeChat;
  }
  if (initialChat?.id === chatId) {
    return initialChat;
  }
  return storeChat;
}

/**
 * Finds assistant by ID.
 */
export function findAssistant(
  assistants: Agent[],
  assistantId?: string | null,
): Agent | undefined {
  if (!assistantId) return undefined;
  return assistants.find((a) => a.id === assistantId);
}

/**
 * Finds project by ID.
 */
export function findProject(
  projects: Project[],
  projectId?: string | null,
): Project | undefined {
  if (!projectId) return undefined;
  return projects.find((p) => p.id === projectId);
}
