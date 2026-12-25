import { and, eq, inArray } from "drizzle-orm";
import { env } from "@/config/env";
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
import { getLogger } from "@/lib/logger";
import { loadUserEnabledMcpServers } from "@/lib/mcp/load-user-enabled-mcp-servers";
import { exploreKbGraph } from "@/lib/rag/explore-kb-graph";
import { hybridSearch } from "@/lib/rag/hybrid-search";
import {
  filterSkillRowsForScope,
  resolveContextSkills,
} from "@/lib/skills/resolve-context-skills";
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

const log = getLogger(["app", "workflows", "context"]);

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

interface LoadWorkflowContextArgs {
  /** Acting user running the workflow (models, MCP servers, artifacts, UI templates). */
  userId: string;
  /** Workflow owner whose config (KBs, skills, linked subagents) is resolved. Defaults to `userId`. */
  ownerId?: string;
  /** Active workflow run ID used to persist MCP-generated files directly to S3. */
  runId?: string;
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

async function fetchWorkflowKbContext(params: {
  userId: string;
  workflowRow: LoadWorkflowContextArgs["workflowRow"];
  readyKbIds: string[];
}): Promise<string> {
  const { userId, workflowRow, readyKbIds } = params;
  if (readyKbIds.length === 0) return "";
  try {
    if (env.RAG_MODE === "file_read") {
      const graph = await exploreKbGraph({ kbIds: readyKbIds, userId });
      if (graph.documents.length > 0) {
        const lines = graph.documents.map(
          (d) => `- "${d.name}" (${d.documentType}): ${d.summary}`,
        );
        return `\n\nKnowledge Base Document Catalog:\n${lines.join("\n")}`;
      }
      return "";
    }

    const query =
      workflowRow.globalContext || workflowRow.description || workflowRow.name;
    const allChunks = await hybridSearch(
      readyKbIds,
      query,
      userId,
      env.TRANSFORM_TOP_K,
    );
    if (allChunks.length > 0) {
      return (
        "\n\nKnowledge Base Context:\n" +
        allChunks.map((c) => c.content).join("\n---\n")
      );
    }
  } catch (err) {
    log.warn("KB retrieval failed for workflow {workflowId}: {error}", {
      workflowId: workflowRow.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return "";
}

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

/**
 * Loads shared execution context for a workflow run: MCP servers, model provider,
 * knowledge base context, skills, and linked subagents.
 */
export async function loadWorkflowContext({
  userId,
  ownerId,
  runId,
  workflowRow,
  nodes,
  modelOverride,
  nodeOverride,
}: LoadWorkflowContextArgs) {
  const configOwnerId = ownerId ?? userId;
  const model = modelOverride ?? workflowRow.modelId ?? null;
  const reasoningEffort =
    nodeOverride?.reasoningEffort ?? workflowRow.reasoningEffort ?? undefined;

  const providerPromise = model
    ? configOwnerId !== userId
      ? resolveProvider(userId, model, reasoningEffort).catch(() =>
          resolveDefaultChatProvider(userId, reasoningEffort),
        )
      : resolveProvider(userId, model, reasoningEffort)
    : resolveDefaultChatProvider(userId, reasoningEffort);

  const skillMode: SkillMode =
    nodeOverride?.skillMode && nodeOverride.skillMode !== "inherit"
      ? nodeOverride.skillMode
      : (workflowRow.skillMode ?? "dynamic");
  const effectiveSkillIds =
    nodeOverride?.skillMode && nodeOverride.skillMode !== "inherit"
      ? (nodeOverride.skillIds ?? [])
      : (workflowRow.skillIds ?? []);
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
      providerPromise,
      skillsPromise,
      linkedSubagentsPromise,
    ]);

  // Capabilities (tool approvals & blocklists) always resolve under the acting user.
  const toolPolicies = await resolveUserToolPolicies({
    userId,
    servers: allServers,
  });

  const rawStepKbIds =
    nodeOverride?.knowledgeBaseIds && nodeOverride.knowledgeBaseIds.length > 0
      ? nodeOverride.knowledgeBaseIds
      : (workflowRow.knowledgeBaseIds ?? []);
  const readyOwnedKbSet = await resolveReadyOwnedKbIds(configOwnerId, [
    ...rawStepKbIds,
    ...rawLinkedSubagents.flatMap((a) => a.knowledgebaseIds),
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
  const stepMcpServerIds = nodeOverride?.mcpServerIds ?? [];
  const allowedServerIds = collectAllowedMcpServerIds(
    stepMcpServerIds,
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

  const [kbContext, registeredMcp] = await Promise.all([
    fetchWorkflowKbContext({
      userId: configOwnerId,
      workflowRow,
      readyKbIds: readyStepKbIds,
    }),
    capTools
      ? registerMcpTools(serversToConnect)
      : Promise.resolve(emptyToolsResult),
  ]);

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
        stagedAttachmentIds: [],
        stagedAttachmentKeys: [],
      })
    : rawMcpTools;

  const canvasEnabled = workflowRow.canvasConfig?.enabled ?? true;
  const anyNodeRequestsArtifact = nodes.some(
    (n) =>
      n.data.kind === "ai_step" &&
      (n.data.toolIds.includes(INTERNAL_TOOL_IDS.MANAGE_ARTIFACT) ||
        (n.data.canvasMode !== undefined &&
          n.data.canvasMode !== "disabled" &&
          n.data.canvasMode !== "inherit")),
  );
  const effectiveArtifactToolSelected =
    (canvasEnabled ||
      (workflowRow.tools || []).includes(INTERNAL_TOOL_IDS.MANAGE_ARTIFACT) ||
      anyNodeRequestsArtifact) &&
    !isInternalToolBlocked(
      "manage_artifact",
      toolPolicies.internalToolOverrides,
    );

  if (effectiveArtifactToolSelected) {
    Object.assign(mcpTools, registerArtifactTool(userId));
    toolSourceMap.manage_artifact = "Internal";
  }

  const uiTemplateBlocked =
    isInternalToolBlocked(
      "interactive_ui",
      toolPolicies.internalToolOverrides,
    ) ||
    isInternalToolBlocked(
      "load_ui_template",
      toolPolicies.internalToolOverrides,
    );

  const availableUiTemplates: UiTemplateSummary[] =
    !uiTemplateBlocked && hasInteractiveUiNode(nodes, workflowRow, stepToolIds)
      ? await loadEnabledUiTemplateSummaries(configOwnerId)
      : [];

  if (capTools && availableUiTemplates.length > 0) {
    Object.assign(mcpTools, registerUiTemplateTool(configOwnerId));
    toolSourceMap.load_ui_template = "Internal";
  }

  if (
    readyStepKbIds.length > 0 &&
    !isInternalToolBlocked(
      "search_knowledge_base",
      toolPolicies.internalToolOverrides,
    )
  ) {
    const kbSubagentConfig =
      typeof resolvedProvider?.sdkProvider?.chat === "function" &&
      resolvedProvider?.modelId
        ? {
            model: resolvedProvider.sdkProvider.chat(resolvedProvider.modelId),
            contextWindow:
              resolvedProvider.modelRow?.contextWindow ?? undefined,
          }
        : undefined;
    Object.assign(
      mcpTools,
      registerKnowledgebaseTool(
        readyStepKbIds,
        true,
        configOwnerId,
        kbSubagentConfig,
      ),
    );
    toolSourceMap.search_knowledge_base = "System";
  }

  return {
    allServers,
    resolvedProvider,
    kbContext,
    availableSkills,
    selectedSkills,
    linkedSubagents,
    availableUiTemplates,
    mcpTools,
    toolSourceMap,
    toolServerIdMap,
    toolRawNameMap,
    internalToolOverrides: toolPolicies.internalToolOverrides,
    autoApprovedMcpToolsByServer: toolPolicies.autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer: toolPolicies.blockedMcpToolsByServer,
    mcpCleanup,
  };
}
