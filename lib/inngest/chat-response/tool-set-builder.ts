import type { LanguageModel, ToolSet } from "ai";
import { and, eq, inArray } from "drizzle-orm";
import { isInternalToolBlocked } from "@/config/tool-approval";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { db } from "@/drizzle/db";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { registerAppHelpTool } from "@/lib/app-tools/register-app-help-tool";
import { registerAppTools } from "@/lib/app-tools/register-app-tools";
import { registerInspectWorkspaceTool } from "@/lib/app-tools/register-inspect-workspace-tool";
import { registerManageWorkflowTool } from "@/lib/app-tools/register-manage-workflow-tool";
import { registerArtifactTool } from "@/lib/chat/register-artifact-tool";
import { registerFileUrlTool } from "@/lib/chat/register-file-url-tool";
import { registerKnowledgebaseTool } from "@/lib/chat/register-knowledgebase-tool";
import { registerMemoryTool } from "@/lib/chat/register-memory-tool";
import { registerSkillTool } from "@/lib/chat/register-skill-tool";
import { registerUiTemplateTool } from "@/lib/chat/register-ui-template-tool";
import {
  filterSkillRowsForScope,
  resolveContextSkills,
  resolveSkillPromptSections,
} from "@/lib/skills/resolve-context-skills";
import { createSubagentDispatchTool } from "@/lib/subagents/create-subagent-dispatch-tool";
import { registerScratchpadTools } from "@/lib/subagents/register-subagent-tools";
import {
  createSubagentModelResolver,
  filterToolsForAgent,
} from "@/lib/subagents/subagent-dispatch-helpers";
import type { Agent } from "@/types/agent/agent";
import type {
  BuildOrchestratorToolSetParams,
  OrchestratorToolSetResult,
  ResolvedChatProvider,
} from "@/types/chat/chat-response-types";
import type { SkillRow } from "@/types/skill/skill-row";
import type { ToolPermissionMode } from "@/types/tool/approval";

/**
 * Filters out any internal tools explicitly marked `"block"` in user overrides.
 */
function filterBlockedInternalTools(
  tools: ToolSet,
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>,
): ToolSet {
  if (!internalToolOverrides) return tools;
  const filtered: ToolSet = {};
  for (const [name, toolDef] of Object.entries(tools)) {
    if (!isInternalToolBlocked(name, internalToolOverrides)) {
      filtered[name] = toolDef;
    }
  }
  return filtered;
}

/** Extracts the active knowledge base IDs targeted by the current chat turn. */
function resolveTargetKbIds(ctx: { activeKbIds?: string[] }): string[] {
  return ctx.activeKbIds ?? [];
}

/**
 * Checks whether a specific internal tool is permitted by selectedTools.
 * Returns true if no restriction filter was passed (`undefined`) or if explicitly included.
 *
 * @param toolId - Internal tool ID to check
 * @param selectedTools - Optional allowed tool ID whitelist
 * @returns Whether the tool is permitted for this execution
 * @author Maruf Bepary
 */
function isInternalToolAllowed(
  toolId: string,
  selectedTools?: string[],
): boolean {
  return selectedTools === undefined || selectedTools.includes(toolId);
}

/**
 * Determines whether subagent task delegation is enabled.
 * True when the explicit `subagentsEnabled` flag is set, `delegate_task` is selected,
 * or the active orchestrator agent / project has linked subagents configured.
 *
 * @param subagentsEnabled - Explicit subagent delegation flag from chat options
 * @param selectedTools - Whitelist of permitted tool IDs
 * @param ctx - Chat context containing optional agentRow and projectRow subagent links
 * @returns Whether subagent delegation is active
 * @author Maruf Bepary
 */
function isSubagentEnabled(
  subagentsEnabled?: boolean,
  selectedTools?: string[],
  ctx?: BuildOrchestratorToolSetParams["ctx"],
): boolean {
  const hasEntitySubagents =
    Boolean(ctx?.agentRow?.subagentIds?.length) ||
    Boolean(ctx?.projectRow?.subagentIds?.length);
  return (
    subagentsEnabled === true ||
    Boolean(selectedTools?.includes(INTERNAL_TOOL_IDS.DELEGATE_TASK)) ||
    hasEntitySubagents
  );
}

/**
 * Builds scratchpad tools if subagent delegation is active.
 *
 * @param enabled - Whether scratchpad tools should be registered
 * @param chatId - Chat session identifier
 * @param messageId - Current assistant message identifier
 * @returns Registered scratchpad tools or empty object
 * @author Maruf Bepary
 */
function buildScratchpadTools(
  enabled: boolean,
  chatId: string,
  messageId: string,
): ToolSet {
  if (!enabled) return {};
  return registerScratchpadTools({
    chatId,
    messageId,
    workerRole: "orchestrator",
  }) as ToolSet;
}

/** Constructs the isolated internal tool set available to a subagent execution. */
function buildIsolatedSubagentTools(params: {
  isolatedToolPool: ToolSet;
  targetAgent: Agent;
  userId: string;
  projectId?: string | null;
  hasAvailableSkills: boolean;
  userSkills?: SkillRow[];
  toolServerIdMap?: Record<string, string>;
  toolSourceMap?: Record<string, string>;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
}): ToolSet {
  const {
    isolatedToolPool,
    targetAgent,
    userId,
    projectId,
    hasAvailableSkills,
    userSkills,
    toolServerIdMap,
    toolSourceMap,
    internalToolOverrides,
  } = params;
  const filtered = filterToolsForAgent(
    isolatedToolPool,
    targetAgent.tools,
    targetAgent.knowledgebaseIds,
    { toolServerIdMap, toolSourceMap },
  );
  const scopedUserSkills =
    userSkills !== undefined
      ? filterSkillRowsForScope(userSkills, {
          projectId,
          agentId: targetAgent.id,
        })
      : [];
  const resolvedAgentSkills =
    userSkills !== undefined
      ? resolveContextSkills({
          skillMode: targetAgent.skillMode,
          skillIds: targetAgent.skillIds ?? [],
          userSkills: scopedUserSkills,
        }).availableSkills
      : [];
  const hasAgentAvailableSkills =
    userSkills !== undefined
      ? resolvedAgentSkills.length > 0
      : Boolean(targetAgent.skillIds?.length) || hasAvailableSkills;
  const resolvedSkillNames = new Set(resolvedAgentSkills.map((s) => s.name));
  const trustedConfigSkillIds = scopedUserSkills
    .filter(
      (s) =>
        resolvedSkillNames.has(s.name) &&
        (targetAgent.skillIds?.includes(s.id) ||
          targetAgent.skillIds?.includes(s.name)),
    )
    .map((s) => s.id);
  const agentSkillTools =
    !isInternalToolBlocked("load_skill", internalToolOverrides) &&
    targetAgent.skillMode !== "none" &&
    hasAgentAvailableSkills
      ? registerSkillTool(userId, {
          projectId,
          agentId: targetAgent.id,
          ...(trustedConfigSkillIds.length > 0
            ? { trustedConfigSkillIds }
            : {}),
        })
      : {};
  return { ...filtered, ...agentSkillTools };
}

/** Builds knowledge base query/explore tools scoped to a subagent's authorized KBs. */
async function buildSubagentKbTools(params: {
  kbIds: string[];
  userId: string;
  kbOwnerId: string;
  kbSubagentModel: LanguageModel;
  kbSubagentContextWindow?: number;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
}): Promise<ToolSet> {
  if (
    isInternalToolBlocked(
      "search_knowledge_base",
      params.internalToolOverrides,
    ) ||
    params.kbIds.length === 0
  ) {
    return {};
  }
  const ownerId = params.kbOwnerId;
  const readyRows = await db
    .select({ id: knowledgebase.id })
    .from(knowledgebase)
    .where(
      and(
        inArray(knowledgebase.id, params.kbIds),
        eq(knowledgebase.userId, ownerId),
        eq(knowledgebase.indexStatus, "ready"),
      ),
    );
  const readyKbIds = readyRows.map((row) => row.id);
  if (readyKbIds.length === 0) {
    return {};
  }
  return registerKnowledgebaseTool(readyKbIds, true, params.userId, {
    model: params.kbSubagentModel,
    contextWindow: params.kbSubagentContextWindow,
    trustedConfigKbIds: readyKbIds,
  });
}

/** Builds dispatch tools that allow the main agent to invoke configured subagents. */
function buildSubagentDispatchTools(params: {
  isSubagentDelegationEnabled: boolean;
  orchestratorActiveTools: ToolSet;
  isolatedToolPool: ToolSet;
  resolved: ResolvedChatProvider;
  resolvedModelId: string;
  workerResolved: ResolvedChatProvider | null;
  userId: string;
  projectId?: string | null;
  hasAvailableSkills: boolean;
  userSkills?: SkillRow[];
  kbSubagentModel: LanguageModel;
  kbSubagentContextWindow?: number;
  scratchpadContext?: { chatId: string; messageId: string };
  allowedSubagents?: BuildOrchestratorToolSetParams["ctx"]["linkedSubagents"];
  toolServerIdMap?: Record<string, string>;
  toolSourceMap?: Record<string, string>;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  wrapSubagentTools?: (workerTools: ToolSet, targetAgent: Agent) => ToolSet;
}): ToolSet {
  if (!params.isSubagentDelegationEnabled) {
    return {};
  }
  const customWorkerModel = params.workerResolved
    ? params.workerResolved.sdkProvider.chat(params.workerResolved.modelId)
    : undefined;
  return {
    delegate_task: createSubagentDispatchTool({
      defaultModel: params.resolved.sdkProvider.chat(params.resolvedModelId),
      customWorkerModel,
      availableTools: params.orchestratorActiveTools,
      scratchpadContext: params.scratchpadContext,
      allowedSubagents: params.allowedSubagents,
      resolveModelById: createSubagentModelResolver(params.userId),
      buildIsolatedTools: (targetAgent) =>
        buildIsolatedSubagentTools({
          isolatedToolPool: params.isolatedToolPool,
          targetAgent,
          userId: params.userId,
          projectId: params.projectId,
          hasAvailableSkills: params.hasAvailableSkills,
          userSkills: params.userSkills,
          toolServerIdMap: params.toolServerIdMap,
          toolSourceMap: params.toolSourceMap,
          internalToolOverrides: params.internalToolOverrides,
        }),
      buildKnowledgebaseTools: (kbIds, targetAgent) =>
        buildSubagentKbTools({
          kbIds,
          userId: params.userId,
          kbOwnerId: targetAgent?.userId ?? params.userId,
          kbSubagentModel: params.kbSubagentModel,
          kbSubagentContextWindow: params.kbSubagentContextWindow,
          internalToolOverrides: params.internalToolOverrides,
        }),
      wrapSubagentTools: params.wrapSubagentTools,
      internalToolOverrides: params.internalToolOverrides,
      resolveSkillPromptSections: (targetAgent) =>
        resolveSkillPromptSections({
          skillMode: targetAgent.skillMode,
          skillIds: targetAgent.skillIds,
          userSkills: filterSkillRowsForScope(params.userSkills ?? [], {
            projectId: params.projectId,
            agentId: targetAgent.id,
          }),
          includeCatalog: !isInternalToolBlocked(
            "load_skill",
            params.internalToolOverrides,
          ),
        }),
    }),
  };
}

/**
 * Builds and registers all orchestrator and subagent dispatch tools.
 * Resolves knowledge base subagent configuration using the dedicated worker model
 * (falling back to orchestrator model) and attaches MCP, artifact, memory, and skill tools.
 *
 * @param params - Full orchestrator tool set builder configuration
 * @returns Configured tools and feature flags for orchestrator execution
 * @author Maruf Bepary
 */
export function buildOrchestratorToolSet(
  params: BuildOrchestratorToolSetParams,
): OrchestratorToolSetResult {
  const {
    userId,
    chatId,
    assistantMessageId,
    isToolCallingModel,
    mcpTools,
    selectedTools,
    ctx,
    fileAttachments,
    isMemoryEnabled,
    subagentsEnabled,
    resolved,
    resolvedModelId,
    workerResolved,
    internalToolOverrides,
  } = params;

  if (!isToolCallingModel) {
    return {
      orchestratorActiveTools: {},
      subagentDispatchTools: {},
      allTools: undefined,
      hasAnyTools: false,
      hasKbTool: false,
      hasArtifactTool: false,
      artifactTools: {},
      isSubagentDelegationEnabled: false,
    };
  }

  const workflowId = ctx.chatRow?.workflowId;
  if (workflowId) {
    const builderTools = filterBlockedInternalTools(
      {
        ...registerInspectWorkspaceTool(userId, { deferLoading: false }),
        ...registerManageWorkflowTool(userId, {
          deferLoading: false,
          lockedWorkflowId: workflowId,
        }),
        ...registerAppHelpTool(),
      },
      internalToolOverrides,
    );
    return {
      orchestratorActiveTools: builderTools,
      subagentDispatchTools: {},
      allTools: builderTools,
      hasAnyTools: Object.keys(builderTools).length > 0,
      hasKbTool: false,
      hasArtifactTool: false,
      artifactTools: {},
      isSubagentDelegationEnabled: false,
    };
  }

  const targetKbIds = resolveTargetKbIds(ctx);
  const kbSubagentModel = workerResolved
    ? workerResolved.sdkProvider.chat(workerResolved.modelId)
    : resolved.sdkProvider.chat(resolvedModelId);
  const kbSubagentContextWindow =
    workerResolved?.contextWindow ??
    workerResolved?.modelRow?.contextWindow ??
    resolved.contextWindow ??
    resolved.modelRow?.contextWindow;

  const kbTools = isInternalToolBlocked(
    "search_knowledge_base",
    internalToolOverrides,
  )
    ? {}
    : registerKnowledgebaseTool(targetKbIds, ctx.kbIsReady ?? false, userId, {
        model: kbSubagentModel,
        contextWindow: kbSubagentContextWindow,
        trustedConfigKbIds: ctx.configKbIds,
      });
  const hasKbTool = Object.keys(kbTools).length > 0;

  const isArtifactSelected =
    !isInternalToolBlocked("manage_artifact", internalToolOverrides) &&
    isInternalToolAllowed(INTERNAL_TOOL_IDS.MANAGE_ARTIFACT, selectedTools);
  const artifactTools = isArtifactSelected ? registerArtifactTool(userId) : {};
  const hasArtifactTool = Object.keys(artifactTools).length > 0;

  const canAutoSaveMemory =
    isMemoryEnabled &&
    ctx.projectRow?.memoryEnabled !== false &&
    ctx.projectRow?.autoSaveMemory !== false &&
    !isInternalToolBlocked("save_memory", internalToolOverrides);

  const memoryTools = canAutoSaveMemory
    ? registerMemoryTool(userId, selectedTools, ctx.chatRow?.projectId)
    : {};

  const skillTools =
    ctx.availableSkills.length > 0 &&
    !isInternalToolBlocked("load_skill", internalToolOverrides)
      ? registerSkillTool(userId, {
          projectId: ctx.chatRow?.projectId,
          agentId: ctx.agentRow?.id ?? ctx.chatRow?.agentId,
        })
      : {};

  const uiTemplateTools =
    params.isInteractiveUiEnabled &&
    (ctx.availableUiTemplates?.length ?? 0) > 0 &&
    !isInternalToolBlocked("load_ui_template", internalToolOverrides)
      ? registerUiTemplateTool(userId)
      : {};

  const appTools = registerAppTools(userId, {
    internalToolOverrides,
    preUnlockedToolNames: params.preUnlockedToolNames,
    includeManageSkill: isInternalToolAllowed(
      INTERNAL_TOOL_IDS.MANAGE_SKILL,
      selectedTools,
    ),
  });

  const isSubagentDelegationEnabled =
    !isInternalToolBlocked("delegate_task", internalToolOverrides) &&
    isSubagentEnabled(subagentsEnabled, selectedTools, ctx);

  const scratchpadTools = filterBlockedInternalTools(
    buildScratchpadTools(
      isSubagentDelegationEnabled,
      chatId,
      assistantMessageId,
    ),
    internalToolOverrides,
  );

  const fileUrlTools =
    fileAttachments.length > 0 &&
    !isInternalToolBlocked("get_file_url", internalToolOverrides)
      ? registerFileUrlTool(fileAttachments)
      : {};

  const orchestratorActiveTools: ToolSet = Object.assign(
    {},
    mcpTools,
    artifactTools,
    memoryTools,
    kbTools,
    skillTools,
    uiTemplateTools,
    appTools,
    fileUrlTools,
    scratchpadTools,
  );

  const isolatedMemoryTools = canAutoSaveMemory
    ? registerMemoryTool(userId, undefined, ctx.chatRow?.projectId)
    : {};
  const isolatedToolPool: ToolSet = Object.assign(
    {},
    params.subagentMcpTools ?? mcpTools,
    isolatedMemoryTools,
    fileUrlTools,
  );

  const subagentDispatchTools = buildSubagentDispatchTools({
    isSubagentDelegationEnabled,
    orchestratorActiveTools,
    isolatedToolPool,
    resolved,
    resolvedModelId,
    workerResolved,
    userId,
    projectId: ctx.chatRow?.projectId,
    hasAvailableSkills: ctx.availableSkills.length > 0,
    userSkills: ctx.userSkills,
    kbSubagentModel,
    kbSubagentContextWindow,
    scratchpadContext: {
      chatId,
      messageId: assistantMessageId,
    },
    allowedSubagents: ctx.linkedSubagents,
    toolServerIdMap: params.toolServerIdMap,
    toolSourceMap: params.toolSourceMap,
    internalToolOverrides,
    wrapSubagentTools: params.wrapSubagentTools,
  });

  const allTools = Object.assign(
    {},
    orchestratorActiveTools,
    subagentDispatchTools,
  );
  const hasAnyTools = Object.keys(allTools).length > 0;

  return {
    orchestratorActiveTools,
    subagentDispatchTools,
    allTools: hasAnyTools ? allTools : undefined,
    hasAnyTools,
    hasKbTool,
    hasArtifactTool,
    artifactTools,
    isSubagentDelegationEnabled,
  };
}
