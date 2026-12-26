import type { ToolSet } from "ai";
import { ARTIFACT_TYPES } from "@/config/artifacts";
import {
  isInternalToolBlocked,
  isToolBlockedByUserPolicy,
} from "@/config/tool-approval";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { registerManageSkillTool } from "@/lib/app-tools/register-manage-skill-tool";
import { registerKnowledgebaseTool } from "@/lib/chat/register-knowledgebase-tool";
import { registerSkillTool } from "@/lib/chat/register-skill-tool";
import { checkVisionSupport } from "@/lib/chat/vision-guard";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";
import { createSubagentDispatchTool } from "@/lib/subagents/create-subagent-dispatch-tool";
import {
  createSubagentModelResolver,
  filterToolsForAgent,
} from "@/lib/subagents/subagent-dispatch-helpers";
import { buildFileContext } from "@/lib/workflows/build-file-context";
import { isSpreadsheetMutationTool } from "@/lib/workflows/is-spreadsheet-mutation-tool";
import { resolveWorkflowToolApprovalMap } from "@/lib/workflows/workflow-tool-approval";
import type { Agent } from "@/types/agent/agent";
import type { Attachment } from "@/types/db/chat-schema";
import type { FilterStepToolsParams } from "@/types/lib/workflows/step-tool-filtering";
import type { ResolvedProvider } from "@/types/provider/resolved-provider";
import type { ToolPermissionMode } from "@/types/tool/approval";
import type {
  AiStepNodeData,
  ArtifactCanvasType,
  WorkflowApprovalConfig,
  WorkflowCanvasConfig,
} from "@/types/workflows/workflow";

/**
 * Resolves the effective canvas mode for an AI step, forcing `"disabled"`
 * when `outputMode` is `"text"` or `"structured"`.
 */
export function resolveEffectiveCanvasMode(
  step: Pick<AiStepNodeData, "outputMode" | "canvasMode">,
): AiStepNodeData["canvasMode"] {
  return step.outputMode === "text" || step.outputMode === "structured"
    ? "disabled"
    : step.canvasMode;
}

/**
 * Resolves effective canvas artifact policy for an AI step node.
 */
export function resolveStepCanvasPolicy(
  nodeCanvasMode: AiStepNodeData["canvasMode"],
  canvasConfig: WorkflowCanvasConfig,
): {
  enabled: boolean;
  enforcedType: ArtifactCanvasType | null;
  allowedTypes: ArtifactCanvasType[];
} {
  if (nodeCanvasMode === "disabled") {
    return { enabled: false, enforcedType: null, allowedTypes: [] };
  }
  if (
    nodeCanvasMode &&
    (ARTIFACT_TYPES as readonly string[]).includes(nodeCanvasMode)
  ) {
    const typedMode = nodeCanvasMode as ArtifactCanvasType;
    return {
      enabled: true,
      enforcedType: typedMode,
      allowedTypes: [typedMode],
    };
  }
  if (!canvasConfig.enabled && nodeCanvasMode !== "any") {
    return { enabled: false, enforcedType: null, allowedTypes: [] };
  }
  const allowed =
    canvasConfig.allowedTypes.length > 0
      ? canvasConfig.allowedTypes
      : ([...ARTIFACT_TYPES] as ArtifactCanvasType[]);
  const enforcedType =
    nodeCanvasMode !== "any" &&
    canvasConfig.defaultType &&
    canvasConfig.defaultType !== "any" &&
    allowed.includes(canvasConfig.defaultType)
      ? canvasConfig.defaultType
      : null;

  return {
    enabled: true,
    enforcedType,
    allowedTypes: allowed,
  };
}

/**
 * Determines whether interactive UI prompt/template support is enabled for an AI step.
 * Always disabled for `structured` output steps to keep JSON extraction clean.
 */
export function isStepInteractiveUiEnabled(
  step: AiStepNodeData,
  workflowRow: { tools?: string[] | null },
  canvasPolicy: { enforcedType: ArtifactCanvasType | null },
): boolean {
  if (step.outputMode === "structured") {
    return false;
  }
  if (canvasPolicy.enforcedType === "ui") {
    return true;
  }
  const allowedToolIds = new Set([
    ...(workflowRow.tools || []),
    ...(step.toolIds || []),
  ]);
  return allowedToolIds.has(INTERNAL_TOOL_IDS.INTERACTIVE_UI);
}

/**
 * Validates that the resolved model supports active tools and image attachments.
 */
export function assertStepModelCapabilities(
  resolvedProvider: ResolvedProvider,
  filteredTools: ToolSet,
  currentAttachmentRows: Attachment[],
): void {
  const capTools = resolvedProvider.modelRow?.capTools ?? true;
  if (!capTools && Object.keys(filteredTools).length > 0) {
    throw new ToolsNotSupportedError();
  }

  const capVision = resolvedProvider.modelRow?.capVision ?? true;
  const hasImageAttachments = currentAttachmentRows.some(
    (a) =>
      a.mimeType?.startsWith("image/") ||
      (a as { type?: string }).type === "image",
  );
  if (!hasImageAttachments) return;

  const stepMessages = [
    {
      role: "user",
      attachments: currentAttachmentRows.map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType ?? undefined,
        type: a.mimeType?.startsWith("image/")
          ? "image"
          : (a as { type?: string }).type,
      })),
    },
  ];
  if (!checkVisionSupport(stepMessages, !!capVision)) {
    throw new VisionNotSupportedError();
  }
}

/** Resolves the MCP server names enabled for a workflow step. */
function resolveStepServerNames(
  step: AiStepNodeData,
  allServers: Array<{ id: string; name: string }>,
): Set<string> {
  const stepServers =
    step.mcpServerIds.length > 0
      ? allServers.filter((s) => step.mcpServerIds.includes(s.id))
      : allServers;
  return new Set(stepServers.map((s) => s.name));
}

/** Returns `true` if a tool name is permitted by the step's allow/block configuration. */
function isToolAllowed(
  toolName: string,
  source: string,
  stepServerNames: Set<string>,
  allowedToolIds: Set<string>,
  serverId?: string,
  rawName?: string,
): boolean {
  if (toolName === "search_knowledge_base" && source === "System") {
    return true;
  }
  const isInternal = source === "Internal" || source === "System";
  const fromAllowedServer = isInternal || stepServerNames.has(source);
  if (!fromAllowedServer) return false;
  if (allowedToolIds.size === 0) return true;

  return Array.from(allowedToolIds).some((id) => {
    const sep = id.indexOf(":tool:");
    if (sep === -1) return false;
    const prefix = id.slice(0, sep);
    const name = id.slice(sep + 6);
    const nameMatches =
      name === toolName || (rawName !== undefined && name === rawName);
    if (!nameMatches) return false;
    if (isInternal) {
      return prefix === "internal" || prefix === "system" || prefix === source;
    }
    return prefix === serverId || prefix === source;
  });
}

/** Registers a single subagent dispatch tool on the workflow step tool map. */
function registerStepSubagentTool(params: {
  step: AiStepNodeData;
  approvalConfig?: WorkflowApprovalConfig;
  allowedToolIds: Set<string>;
  linkedSubagents?: Agent[];
  resolvedProvider?: ResolvedProvider;
  userId: string;
  dryRun?: boolean;
  runMcpTools: ToolSet;
  filteredTools: ToolSet;
  runToolSourceMap: Record<string, string>;
  runToolServerIdMap?: Record<string, string>;
  runToolRawNameMap?: Record<string, string>;
  serverIdByName: Map<string, string>;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  autoApprovedMcpToolsByServer?: Record<string, string[]>;
  blockedMcpToolsByServer?: Record<string, string[]>;
}): void {
  const {
    step,
    approvalConfig,
    allowedToolIds,
    linkedSubagents,
    resolvedProvider,
    userId,
    dryRun,
    runMcpTools,
    filteredTools,
    runToolSourceMap,
    runToolServerIdMap,
    runToolRawNameMap,
    serverIdByName,
    internalToolOverrides,
    autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer,
  } = params;

  const hasStepSubagents = Boolean(
    step.subagentIds && step.subagentIds.length > 0,
  );
  if (
    isInternalToolBlocked("delegate_task", internalToolOverrides) ||
    !(
      allowedToolIds.has(INTERNAL_TOOL_IDS.DELEGATE_TASK) || hasStepSubagents
    ) ||
    !linkedSubagents ||
    linkedSubagents.length === 0 ||
    !resolvedProvider
  ) {
    return;
  }

  const effectiveMode =
    !step.toolApprovalMode || step.toolApprovalMode === "inherit"
      ? (approvalConfig?.toolApprovalMode ?? "auto")
      : step.toolApprovalMode;

  const filterToolsExcludingApproval = (
    tools: ToolSet,
    sourceMap: Record<string, string>,
    serverIdMap?: Record<string, string>,
  ): ToolSet => {
    if (effectiveMode !== "ask") {
      return tools;
    }
    // Workflow subagents execute inside a single step without pause/resume,
    // so strip any tool requiring user approval (fail-closed).
    const approvalMap = resolveWorkflowToolApprovalMap(
      Object.keys(tools),
      step.toolApprovalMode,
      approvalConfig ?? {
        defaultReviewGate: "none",
        toolApprovalMode: "ask",
        autoApprovedTools: [],
      },
      sourceMap,
      serverIdMap,
      runToolRawNameMap,
      {
        internalToolOverrides,
        autoApprovedMcpToolsByServer,
        blockedMcpToolsByServer,
      },
    );
    return Object.fromEntries(
      Object.entries(tools).filter(
        ([toolName]) => approvalMap[toolName] !== "user-approval",
      ),
    );
  };

  const baseSourceMap: Record<string, string> = { ...runToolSourceMap };
  for (const internalTool of ["load_skill", "manage_skill"]) {
    if (internalTool in filteredTools) {
      baseSourceMap[internalTool] = "Internal";
    }
  }

  filteredTools.delegate_task = createSubagentDispatchTool({
    defaultModel: resolvedProvider.sdkProvider.chat(resolvedProvider.modelId),
    availableTools: filterToolsExcludingApproval(
      { ...filteredTools },
      baseSourceMap,
      runToolServerIdMap,
    ),
    allowedSubagents: linkedSubagents,
    internalToolOverrides,
    resolveModelById: createSubagentModelResolver(userId),
    buildIsolatedTools: (agent) => {
      const resolveServerId = (toolName: string): string | undefined =>
        runToolServerIdMap?.[toolName] ??
        serverIdByName.get(runToolSourceMap[toolName]);

      const candidateEntries = Object.entries({
        ...runMcpTools,
        ...filteredTools,
      }).filter(
        ([toolName]) =>
          toolName !== "search_knowledge_base" &&
          !(dryRun && isSpreadsheetMutationTool(toolName)) &&
          !isToolBlockedByUserPolicy({
            toolName,
            source: runToolSourceMap[toolName],
            serverId: resolveServerId(toolName),
            rawName: runToolRawNameMap?.[toolName],
            internalToolOverrides,
            blockedMcpToolsByServer,
          }),
      );
      const candidateTools = Object.fromEntries(candidateEntries);

      const isolatedToolSourceMap: Record<string, string> = {
        ...runToolSourceMap,
      };
      for (const internalTool of ["load_skill", "manage_skill"]) {
        if (internalTool in candidateTools) {
          isolatedToolSourceMap[internalTool] = "Internal";
        }
      }

      const isolatedToolServerIdMap: Record<string, string> = {
        ...runToolServerIdMap,
      };
      for (const [toolName] of candidateEntries) {
        const resolvedServerId = resolveServerId(toolName);
        if (resolvedServerId) {
          isolatedToolServerIdMap[toolName] = resolvedServerId;
        }
      }

      const isolated = filterToolsForAgent(
        candidateTools,
        agent.tools,
        agent.knowledgebaseIds,
        {
          toolSourceMap: isolatedToolSourceMap,
          toolServerIdMap: isolatedToolServerIdMap,
        },
      );
      return filterToolsExcludingApproval(
        isolated,
        isolatedToolSourceMap,
        isolatedToolServerIdMap,
      );
    },
    buildKnowledgebaseTools: (kbIds) =>
      isInternalToolBlocked("search_knowledge_base", internalToolOverrides)
        ? {}
        : registerKnowledgebaseTool(kbIds, true, userId, {
            model: resolvedProvider.sdkProvider.chat(resolvedProvider.modelId),
            contextWindow:
              resolvedProvider.modelRow?.contextWindow ?? undefined,
            trustedConfigKbIds: kbIds,
          }),
  });
}

/** Partitions and filters internal, MCP, and subagent tools for a workflow step. */
function buildStepToolMaps(params: {
  filteredEntries: Array<[string, ToolSet[string]]>;
  filteredTools: ToolSet;
  runToolSourceMap: Record<string, string>;
  runToolServerIdMap?: Record<string, string>;
  runToolRawNameMap?: Record<string, string>;
}) {
  const {
    filteredEntries,
    filteredTools,
    runToolSourceMap,
    runToolServerIdMap,
    runToolRawNameMap,
  } = params;

  const toolSourceMap = Object.fromEntries(
    filteredEntries.map(([toolName]) => [toolName, runToolSourceMap[toolName]]),
  ) as Record<string, string>;
  for (const internalTool of ["load_skill", "manage_skill", "delegate_task"]) {
    if (internalTool in filteredTools) {
      toolSourceMap[internalTool] = "Internal";
    }
  }

  const toolServerIdMap: Record<string, string> = {};
  const toolRawNameMap: Record<string, string> = {};
  for (const [toolName] of filteredEntries) {
    if (runToolServerIdMap?.[toolName]) {
      toolServerIdMap[toolName] = runToolServerIdMap[toolName];
    }
    if (runToolRawNameMap?.[toolName]) {
      toolRawNameMap[toolName] = runToolRawNameMap[toolName];
    }
  }

  return { toolSourceMap, toolServerIdMap, toolRawNameMap };
}

/**
 * Filters tools available to a workflow AI step node, respecting canvas policy,
 * dry-run protections, skills, subagents, and active staged workbooks.
 */
export function filterStepTools(params: FilterStepToolsParams): {
  filteredTools: ToolSet;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  toolRawNameMap: Record<string, string>;
  stepServerNames: Set<string>;
} {
  const {
    step,
    workflowRow,
    allServers,
    runMcpTools,
    runToolSourceMap,
    runToolServerIdMap,
    runToolRawNameMap,
    internalToolOverrides,
    autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer,
    userId,
    configOwnerId,
    skillCatalog,
    dryRun,
    linkedSubagents,
    resolvedProvider,
  } = params;

  const stepServerNames = resolveStepServerNames(step, allServers);
  const serverIdByName = new Map<string, string>(
    allServers.map((s) => [s.name, s.id]),
  );
  const canvasPolicy = resolveStepCanvasPolicy(
    resolveEffectiveCanvasMode(step),
    workflowRow.canvasConfig,
  );
  const interactiveUiEnabled = isStepInteractiveUiEnabled(
    step,
    workflowRow,
    canvasPolicy,
  );
  const allowedToolIds = new Set([
    ...(workflowRow.tools || []),
    ...(step.toolIds || []),
  ]);

  const filteredEntries = Object.entries(runMcpTools).filter(([toolName]) => {
    const source = runToolSourceMap[toolName];
    const resolvedServerId =
      runToolServerIdMap?.[toolName] ?? serverIdByName.get(source);
    const rawName = runToolRawNameMap?.[toolName];

    // Enforce user blocklists before `isToolAllowed` (which short-circuits KB search).
    if (
      isToolBlockedByUserPolicy({
        toolName,
        source,
        serverId: resolvedServerId,
        rawName,
        internalToolOverrides,
        blockedMcpToolsByServer,
      })
    ) {
      return false;
    }
    if (dryRun && isSpreadsheetMutationTool(toolName)) {
      return false;
    }
    if (toolName === "manage_artifact" && !canvasPolicy.enabled) {
      return false;
    }
    if (toolName === "load_ui_template") {
      return interactiveUiEnabled;
    }
    return isToolAllowed(
      toolName,
      source,
      stepServerNames,
      allowedToolIds,
      resolvedServerId,
      rawName,
    );
  });

  const effectiveConfigOwnerId = configOwnerId ?? userId;
  const filteredTools = Object.fromEntries(filteredEntries);
  if (
    skillCatalog.length > 0 &&
    !isInternalToolBlocked("load_skill", internalToolOverrides)
  ) {
    Object.assign(
      filteredTools,
      registerSkillTool(effectiveConfigOwnerId, {
        agentId: step.agentId ?? undefined,
      }),
    );
  }
  if (
    allowedToolIds.has(INTERNAL_TOOL_IDS.MANAGE_SKILL) &&
    !isInternalToolBlocked("manage_skill", internalToolOverrides)
  ) {
    Object.assign(
      filteredTools,
      registerManageSkillTool(userId, { deferLoading: false }),
    );
  }

  registerStepSubagentTool({
    step,
    approvalConfig: workflowRow.approvalConfig,
    allowedToolIds,
    linkedSubagents,
    resolvedProvider,
    userId,
    dryRun,
    runMcpTools,
    filteredTools,
    runToolSourceMap,
    runToolServerIdMap,
    runToolRawNameMap,
    serverIdByName,
    internalToolOverrides,
    autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer,
  });

  const maps = buildStepToolMaps({
    filteredEntries,
    filteredTools,
    runToolSourceMap,
    runToolServerIdMap,
    runToolRawNameMap,
  });

  return {
    filteredTools,
    ...maps,
    stepServerNames,
  };
}

/**
 * Builds the file context prompt block for a workflow node from current attachments.
 */
export async function resolveStepFileContext(
  currentAttachmentRows: Attachment[],
  userId: string,
): Promise<string> {
  if (currentAttachmentRows.length > 0) {
    const { fileContext } = await buildFileContext(
      currentAttachmentRows.map((r) => r.id),
      userId,
    );
    return fileContext;
  }
  return "";
}
