import { and, eq, inArray } from "drizzle-orm";
import { isInternalToolBlocked } from "@/config/tool-approval";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { db } from "@/drizzle/db";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { resolveLinkedSubagents } from "@/lib/agents/resolve-linked-subagents";
import { registerArtifactTool } from "@/lib/chat/register-artifact-tool";
import { registerKnowledgebaseTool } from "@/lib/chat/register-knowledgebase-tool";
import { registerMcpTools } from "@/lib/chat/register-mcp-tools";
import { registerUiTemplateTool } from "@/lib/chat/register-ui-template-tool";
import { resolveDefaultChatProvider } from "@/lib/chat/resolve-default-chat-provider";
import { resolveProvider } from "@/lib/chat/resolve-provider";
import { loadEnabledUiTemplateSummaries } from "@/lib/chat/resolve-ui-template";
import { resolveUserToolPolicies } from "@/lib/chat/resolve-user-tool-policies";
import { wrapToolMapWithFilePersistence } from "@/lib/chat/wrap-mcp-tool-file-persistence";
import { loadUserEnabledMcpServers } from "@/lib/mcp/load-user-enabled-mcp-servers";
import {
  filterSkillRowsForScope,
  resolveContextSkills,
} from "@/lib/skills/resolve-context-skills";
import { fetchWorkflowKbContext } from "@/lib/workflows/fetch-workflow-kb-context";
import { buildKbSetKey } from "@/lib/workflows/prefetch-workflow-kb-contexts";
import {
  isStepInteractiveUiEnabled,
  resolveEffectiveCanvasMode,
  resolveStepCanvasPolicy,
} from "@/lib/workflows/step-tool-filtering";
import type { Agent } from "@/types/agent/agent";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type { SkillRow } from "@/types/skill/skill-row";
import type { UiTemplateSummary } from "@/types/ui-template/ui-template";
import {
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
  type WorkflowCanvasConfig,
  type WorkflowNode,
} from "@/types/workflows/workflow";

/** Per-node overrides applied when loading workflow execution context. */
interface NodeContextOverride {
  agentId?: string;
  reasoningEffort?: ReasoningEffort;
  knowledgeBaseIds?: string[];
  skillMode?: "inherit" | SkillMode;
  skillIds?: string[];
  subagentIds?: string[];
  mcpServerIds?: string[];
  toolIds?: string[];
}

/** Input arguments accepted by {@link loadWorkflowContext}. */
interface LoadWorkflowContextArgs {
  /** Acting user running the workflow (models, MCP servers, artifacts, UI templates). */
  userId: string;
  /** Workflow owner whose config (KBs, skills, linked subagents) is resolved. Defaults to `userId`. */
  ownerId?: string;
  /** Active workflow run ID used to persist MCP-generated files directly to S3. */
  runId?: string;
  /** Durable KB context map pre-computed once in `initialize-workflow-run`. */
  prefetchedKbContextByKey?: Record<string, string>;
  workflowRow: {
    id: string;
    name: string;
    description?: string | null;
    modelId?: string | null;
    reasoningEffort?: ReasoningEffort | null;
    knowledgeBaseIds?: string[];
    globalContext?: string | null;
    tools?: string[];
    skillMode?: SkillMode;
    skillIds?: string[];
    subagentIds?: string[];
    canvasConfig?: WorkflowCanvasConfig;
  };
  nodes: WorkflowNode[];
  modelOverride?: string | null;
  nodeOverride?: NodeContextOverride;
}

/** Collects unique MCP server IDs authorized across the workflow graph. */
function collectAllowedMcpServerIds(
  stepServerIds: string[],
  stepToolIds: string[],
  linkedSubagents: Agent[],
): Set<string> | null {
  const stepHasAllowlist = stepServerIds.length > 0 || stepToolIds.length > 0;
  const allSubagentsHaveAllowlist = linkedSubagents.every(
    (a) => a.tools.length > 0,
  );
  if (!stepHasAllowlist || !allSubagentsHaveAllowlist) {
    return null;
  }

  const allowed = new Set<string>(stepServerIds);
  const allToolIds = [
    ...stepToolIds,
    ...linkedSubagents.flatMap((a) => a.tools),
  ];
  for (const id of allToolIds) {
    const sep = id.indexOf(":tool:");
    if (sep === -1) continue;
    const prefix = id.slice(0, sep);
    if (prefix && prefix !== "internal" && prefix !== "system") {
      allowed.add(prefix);
    }
  }
  return allowed;
}

/** Resolves the subset of owned knowledge base IDs that are in `"ready"` state. */
async function resolveReadyOwnedKbIds(
  userId: string,
  candidateIds: string[],
): Promise<Set<string>> {
  const uniqueIds = [...new Set(candidateIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Set();

  const rows = await db
    .select({ id: knowledgebase.id })
    .from(knowledgebase)
    .where(
      and(
        inArray(knowledgebase.id, uniqueIds),
        eq(knowledgebase.userId, userId),
        eq(knowledgebase.indexStatus, "ready"),
      ),
    );
  return new Set(rows.map((r) => r.id));
}

/** Returns `true` if the workflow graph contains any interactive UI rendering node. */
function hasInteractiveUiNode(
  nodes: WorkflowNode[],
  workflowRow: LoadWorkflowContextArgs["workflowRow"],
  stepToolIds: string[],
): boolean {
  const effectiveCanvasConfig =
    workflowRow.canvasConfig ?? DEFAULT_WORKFLOW_CANVAS_CONFIG;
  const mergedTools = [...(workflowRow.tools ?? []), ...stepToolIds];
  return nodes.some((n) => {
    if (n.data.kind !== "ai_step") return false;
    const canvasPolicy = resolveStepCanvasPolicy(
      resolveEffectiveCanvasMode(n.data),
      effectiveCanvasConfig,
    );
    return isStepInteractiveUiEnabled(
      n.data,
      { tools: mergedTools },
      canvasPolicy,
    );
  });
}

/** Resolves the AI provider configuration for a workflow step. */
function resolveWorkflowProvider(
  userId: string,
  configOwnerId: string,
  model: string | null,
  reasoningEffort: ReasoningEffort | undefined,
) {
  if (!model) {
    return resolveDefaultChatProvider(userId, reasoningEffort);
  }
  if (configOwnerId !== userId) {
    return resolveProvider(userId, model, reasoningEffort).catch(() =>
      resolveDefaultChatProvider(userId, reasoningEffort),
    );
  }
  return resolveProvider(userId, model, reasoningEffort);
}

/** Resolves skill loading configuration for a workflow execution context. */
function resolveWorkflowSkillConfig(
  workflowRow: LoadWorkflowContextArgs["workflowRow"],
  nodeOverride?: NodeContextOverride,
): { skillMode: SkillMode; effectiveSkillIds: string[] } {
  if (nodeOverride?.skillMode && nodeOverride.skillMode !== "inherit") {
    return {
      skillMode: nodeOverride.skillMode,
      effectiveSkillIds: nodeOverride.skillIds ?? [],
    };
  }
  return {
    skillMode: workflowRow.skillMode ?? "dynamic",
    effectiveSkillIds: workflowRow.skillIds ?? [],
  };
}

/** Selects the prefetched KB context promise matching the step's active KB IDs. */
function resolveWorkflowKbContextPromise(params: {
  readyStepKbIds: string[];
  prefetchedKbContextByKey?: Record<string, string>;
  configOwnerId: string;
  actorId: string;
  workflowRow: LoadWorkflowContextArgs["workflowRow"];
}): Promise<string> {
  const {
    readyStepKbIds,
    prefetchedKbContextByKey,
    configOwnerId,
    actorId,
    workflowRow,
  } = params;
  const stepKbKey = buildKbSetKey(readyStepKbIds);
  if (stepKbKey === "") return Promise.resolve("");
  if (
    prefetchedKbContextByKey &&
    Object.hasOwn(prefetchedKbContextByKey, stepKbKey)
  ) {
    return Promise.resolve(prefetchedKbContextByKey[stepKbKey]!);
  }
  return fetchWorkflowKbContext({
    userId: configOwnerId,
    actorId,
    workflowRow,
    readyKbIds: readyStepKbIds,
  });
}

/** Returns `true` when the workflow artifact persistence tool should be enabled for the step. */
function shouldEnableWorkflowArtifactTool(
  workflowRow: LoadWorkflowContextArgs["workflowRow"],
  nodes: WorkflowNode[],
  internalToolOverrides: Awaited<
    ReturnType<typeof resolveUserToolPolicies>
  >["internalToolOverrides"],
): boolean {
  if (isInternalToolBlocked("manage_artifact", internalToolOverrides)) {
    return false;
  }
  const canvasEnabled = workflowRow.canvasConfig?.enabled ?? true;
  if (
    canvasEnabled ||
    (workflowRow.tools || []).includes(INTERNAL_TOOL_IDS.MANAGE_ARTIFACT)
  ) {
    return true;
  }
  return nodes.some(
    (n) =>
      n.data.kind === "ai_step" &&
      (n.data.toolIds.includes(INTERNAL_TOOL_IDS.MANAGE_ARTIFACT) ||
        (n.data.canvasMode !== undefined &&
          n.data.canvasMode !== "disabled" &&
          n.data.canvasMode !== "inherit")),
  );
}

/** Registers internal, MCP, KB, and subagent tools onto the workflow step runtime. */
function registerWorkflowRuntimeTools(params: {
  userId: string;
  configOwnerId: string;
  runId?: string;
  workflowRow: LoadWorkflowContextArgs["workflowRow"];
  nodes: WorkflowNode[];
  capTools: boolean;
  readyStepKbIds: string[];
  availableUiTemplates: UiTemplateSummary[];
  resolvedProvider: Awaited<ReturnType<typeof resolveWorkflowProvider>>;
  registeredMcp: Awaited<ReturnType<typeof registerMcpTools>>;
  internalToolOverrides: Awaited<
    ReturnType<typeof resolveUserToolPolicies>
  >["internalToolOverrides"];
}) {
  const {
    userId,
    configOwnerId,
    runId,
    workflowRow,
    nodes,
    capTools,
    readyStepKbIds,
    availableUiTemplates,
    resolvedProvider,
    registeredMcp,
    internalToolOverrides,
  } = params;
  const {
    mcpTools: rawMcpTools,
    toolSourceMap,
    toolServerIdMap,
    toolRawNameMap,
    mcpCleanup,
  } = registeredMcp;

  const mcpTools = runId
    ? wrapToolMapWithFilePersistence(rawMcpTools, {
        userId,
        owner: { kind: "workflow", runId },
        s3Prefix: "workflow-outputs",
      })
    : rawMcpTools;

  if (
    shouldEnableWorkflowArtifactTool(workflowRow, nodes, internalToolOverrides)
  ) {
    Object.assign(mcpTools, registerArtifactTool(userId));
    toolSourceMap.manage_artifact = "Internal";
  }

  if (capTools && availableUiTemplates.length > 0) {
    Object.assign(mcpTools, registerUiTemplateTool(configOwnerId));
    toolSourceMap.load_ui_template = "Internal";
  }

  if (
    readyStepKbIds.length > 0 &&
    !isInternalToolBlocked("search_knowledge_base", internalToolOverrides)
  ) {
    const kbSubagentConfig =
      typeof resolvedProvider?.sdkProvider?.chat === "function" &&
      resolvedProvider?.modelId
        ? {
            model: resolvedProvider.sdkProvider.chat(resolvedProvider.modelId),
            contextWindow:
              resolvedProvider.modelRow?.contextWindow ?? undefined,
            trustedConfigKbIds: readyStepKbIds,
          }
        : { trustedConfigKbIds: readyStepKbIds };
    Object.assign(
      mcpTools,
      registerKnowledgebaseTool(readyStepKbIds, true, userId, kbSubagentConfig),
    );
    toolSourceMap.search_knowledge_base = "System";
  }

  return {
    mcpTools,
    toolSourceMap,
    toolServerIdMap,
    toolRawNameMap,
    mcpCleanup,
  };
}

/**
 * Loads shared execution context for a workflow run: MCP servers, model provider,
 * knowledge base context, skills, and linked subagents.
 */
export async function loadWorkflowContext({
  userId,
  ownerId,
  runId,
  prefetchedKbContextByKey,
  workflowRow,
  nodes,
  modelOverride,
  nodeOverride,
}: LoadWorkflowContextArgs) {
  const configOwnerId = ownerId ?? userId;
  const model = modelOverride ?? workflowRow.modelId ?? null;
  const reasoningEffort =
    nodeOverride?.reasoningEffort ?? workflowRow.reasoningEffort ?? undefined;
  const { skillMode, effectiveSkillIds } = resolveWorkflowSkillConfig(
    workflowRow,
    nodeOverride,
  );

  const skillsPromise: Promise<SkillRow[]> =
    skillMode === "none"
      ? Promise.resolve([])
      : (db
          .select()
          .from(skill)
          .where(
            and(eq(skill.userId, configOwnerId), eq(skill.enabled, true)),
          ) as Promise<SkillRow[]>);

  const effectiveSubagentIds =
    nodeOverride?.subagentIds && nodeOverride.subagentIds.length > 0
      ? nodeOverride.subagentIds
      : workflowRow.subagentIds;
  const linkedSubagentsPromise =
    effectiveSubagentIds && effectiveSubagentIds.length > 0
      ? resolveLinkedSubagents(configOwnerId, effectiveSubagentIds)
      : Promise.resolve([] as Agent[]);

  const [allServers, resolvedProvider, userSkills, rawLinkedSubagents] =
    await Promise.all([
      loadUserEnabledMcpServers(userId),
      resolveWorkflowProvider(userId, configOwnerId, model, reasoningEffort),
      skillsPromise,
      linkedSubagentsPromise,
    ]);

  const rawStepKbIds =
    nodeOverride?.knowledgeBaseIds && nodeOverride.knowledgeBaseIds.length > 0
      ? nodeOverride.knowledgeBaseIds
      : (workflowRow.knowledgeBaseIds ?? []);

  // Capabilities (tool approvals & blocklists) always resolve under the acting user.
  const [toolPolicies, readyOwnedKbSet] = await Promise.all([
    resolveUserToolPolicies({
      userId,
      servers: allServers,
    }),
    resolveReadyOwnedKbIds(configOwnerId, [
      ...rawStepKbIds,
      ...rawLinkedSubagents.flatMap((a) => a.knowledgebaseIds),
    ]),
  ]);
  const readyStepKbIds = rawStepKbIds.filter((id) => readyOwnedKbSet.has(id));
  const linkedSubagents = rawLinkedSubagents.map((a) => ({
    ...a,
    knowledgebaseIds: a.knowledgebaseIds.filter((id) =>
      readyOwnedKbSet.has(id),
    ),
  }));

  const { availableSkills, selectedSkills } = resolveContextSkills({
    skillMode,
    skillIds: effectiveSkillIds,
    userSkills: filterSkillRowsForScope(userSkills, {
      agentId: nodeOverride?.agentId,
    }),
  });

  const capTools = resolvedProvider?.modelRow?.capTools ?? true;
  const stepToolIds = nodeOverride?.toolIds ?? workflowRow.tools ?? [];
  const allowedServerIds = collectAllowedMcpServerIds(
    nodeOverride?.mcpServerIds ?? [],
    stepToolIds,
    linkedSubagents,
  );
  const serversToConnect: McpServerConfig[] = allowedServerIds
    ? allServers.filter((s) => allowedServerIds.has(s.id))
    : allServers;

  const emptyToolsResult = {
    mcpTools: {} as Awaited<ReturnType<typeof registerMcpTools>>["mcpTools"],
    toolSourceMap: {} as Record<string, string>,
    toolServerIdMap: {} as Record<string, string>,
    toolRawNameMap: {} as Record<string, string>,
    mcpCleanup: async () => {},
  };

  const uiTemplateBlocked =
    isInternalToolBlocked(
      "interactive_ui",
      toolPolicies.internalToolOverrides,
    ) ||
    isInternalToolBlocked(
      "load_ui_template",
      toolPolicies.internalToolOverrides,
    );

  const [kbContext, registeredMcp, availableUiTemplates] = await Promise.all([
    resolveWorkflowKbContextPromise({
      readyStepKbIds,
      prefetchedKbContextByKey,
      configOwnerId,
      actorId: userId,
      workflowRow,
    }),
    capTools
      ? registerMcpTools(serversToConnect)
      : Promise.resolve(emptyToolsResult),
    !uiTemplateBlocked && hasInteractiveUiNode(nodes, workflowRow, stepToolIds)
      ? loadEnabledUiTemplateSummaries(configOwnerId)
      : Promise.resolve([] as UiTemplateSummary[]),
  ]);

  const toolsState = registerWorkflowRuntimeTools({
    userId,
    configOwnerId,
    runId,
    workflowRow,
    nodes,
    capTools,
    readyStepKbIds,
    availableUiTemplates,
    resolvedProvider,
    registeredMcp,
    internalToolOverrides: toolPolicies.internalToolOverrides,
  });

  return {
    allServers,
    resolvedProvider,
    kbContext,
    availableSkills,
    selectedSkills,
    linkedSubagents,
    availableUiTemplates,
    ...toolsState,
    internalToolOverrides: toolPolicies.internalToolOverrides,
    autoApprovedMcpToolsByServer: toolPolicies.autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer: toolPolicies.blockedMcpToolsByServer,
  };
}
