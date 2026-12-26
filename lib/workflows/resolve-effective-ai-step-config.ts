import type { Agent } from "@/types/agent/agent";
import type { EffectiveAiStepConfig } from "@/types/lib/workflows/resolve-effective-ai-step-config";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type { AiStepNodeData } from "@/types/workflows/workflow";

/** Inputs required to compute the effective configuration for an AI step node. */
interface ResolveEffectiveAiStepConfigArgs {
  nodeData: AiStepNodeData;
  linkedAgent?: Agent | null;
  workflowRow: {
    modelId?: string | null;
    reasoningEffort?: ReasoningEffort | null;
    knowledgeBaseIds?: string[];
    skillMode?: SkillMode;
    skillIds?: string[];
    subagentIds?: string[];
    tools?: string[];
  };
}

/** Resolves the effective model ID and reasoning effort by falling back to workflow defaults. */
function resolveModelAndEffort(
  nodeData: AiStepNodeData,
  linkedAgent: Agent | null | undefined,
  workflowRow: ResolveEffectiveAiStepConfigArgs["workflowRow"],
): { modelId: string | null; reasoningEffort: ReasoningEffort | undefined } {
  if (nodeData.modelId) {
    return {
      modelId: nodeData.modelId,
      reasoningEffort: nodeData.reasoningEffort,
    };
  }
  if (linkedAgent?.modelId) {
    return {
      modelId: linkedAgent.modelId,
      reasoningEffort:
        nodeData.reasoningEffort ?? linkedAgent.reasoningEffort ?? undefined,
    };
  }
  return {
    modelId: workflowRow.modelId ?? null,
    reasoningEffort:
      nodeData.reasoningEffort ?? workflowRow.reasoningEffort ?? undefined,
  };
}

/** Resolves the effective skill ID list for an AI step. */
function resolveSkills(
  nodeData: AiStepNodeData,
  linkedAgent: Agent | null | undefined,
  workflowRow: ResolveEffectiveAiStepConfigArgs["workflowRow"],
): { skillMode: SkillMode; skillIds: string[] } {
  if (nodeData.skillMode && nodeData.skillMode !== "inherit") {
    return {
      skillMode: nodeData.skillMode,
      skillIds: nodeData.skillIds ?? [],
    };
  }
  if (linkedAgent) {
    return {
      skillMode: linkedAgent.skillMode,
      skillIds: linkedAgent.skillIds,
    };
  }
  return {
    skillMode: workflowRow.skillMode ?? "dynamic",
    skillIds: workflowRow.skillIds ?? [],
  };
}

/** Returns the first non-empty string array from the provided candidates. */
function firstNonEmpty(
  ...candidates: Array<readonly string[] | undefined>
): string[] {
  for (const list of candidates) {
    if (list && list.length > 0) {
      return [...list];
    }
  }
  return [];
}

/** Extracts unique MCP server IDs referenced by qualified tool IDs. */
function extractMcpServerIdsFromTools(toolIds: readonly string[]): string[] {
  const serverIds = new Set<string>();
  for (const id of toolIds) {
    const [serverId, kind] = id.split(":");
    if (kind === "tool" && serverId && serverId !== "internal") {
      serverIds.add(serverId);
    }
  }
  return [...serverIds];
}

/**
 * Merges `ai_step` node overrides, an optional linked `Agent`, and workflow-level
 * defaults using strict `Node -> Agent -> Workflow` precedence.
 */
export function resolveEffectiveAiStepConfig({
  nodeData,
  linkedAgent,
  workflowRow,
}: ResolveEffectiveAiStepConfigArgs): EffectiveAiStepConfig {
  const { modelId, reasoningEffort } = resolveModelAndEffort(
    nodeData,
    linkedAgent,
    workflowRow,
  );
  const { skillMode, skillIds } = resolveSkills(
    nodeData,
    linkedAgent,
    workflowRow,
  );
  const toolIds = firstNonEmpty(
    nodeData.toolIds,
    linkedAgent?.tools,
    workflowRow.tools,
  );

  return {
    modelId,
    reasoningEffort,
    knowledgeBaseIds: firstNonEmpty(
      nodeData.knowledgeBaseIds,
      linkedAgent?.knowledgebaseIds,
      workflowRow.knowledgeBaseIds,
    ),
    skillMode,
    skillIds,
    subagentIds: firstNonEmpty(
      nodeData.subagentIds,
      linkedAgent?.subagentIds,
      workflowRow.subagentIds,
    ),
    toolIds,
    mcpServerIds:
      nodeData.mcpServerIds.length > 0
        ? [...nodeData.mcpServerIds]
        : extractMcpServerIdsFromTools(toolIds),
    agentPersonaPrompt: linkedAgent?.prompt || undefined,
  };
}
