import { isBuiltInAgentId } from "@/config/built-in-agents";
import { resolveModelRef } from "@/lib/data-transfer/import-entities";
import { remapIds, remapToolIds } from "@/lib/data-transfer/import-helpers";
import type { ImportContext } from "@/types/lib/data-transfer/import-entities";
import type { PortableModelRef } from "@/types/schemas/data-transfer/data-transfer";
import type { WorkflowNodeData } from "@/types/workflows/workflow";

/**
 * Normalizes an imported workflow node's `data` payload: strips `modelRef`, resolves
 * portable model refs, remaps owned agent/skill/subagent/MCP/tool refs, and strips
 * unowned knowledge base or MCP server references.
 */
export function normalizeWorkflowNodeData(
  rawData: Record<string, unknown>,
  ctx: ImportContext,
  subagentFallback: Set<string>,
  label: string,
): WorkflowNodeData {
  const { modelRef, ...rest } = rawData as unknown as WorkflowNodeData & {
    modelRef?: PortableModelRef | null;
  };
  const data = { ...rest } as WorkflowNodeData;

  if (
    data.kind === "ai_step" ||
    data.kind === "if_condition" ||
    data.kind === "filter"
  ) {
    if (modelRef !== undefined) {
      const resolved = resolveModelRef(
        modelRef,
        ctx.maps.modelKeyToId,
        ctx.warnings,
        label,
      );
      data.modelId = resolved ?? undefined;
    } else {
      data.modelId = undefined;
    }
  }

  if (data.kind === "ai_step") {
    if (data.agentId) {
      data.agentId = isBuiltInAgentId(data.agentId)
        ? data.agentId
        : (ctx.maps.agentIdMap.get(data.agentId) ??
          (ctx.owned.agentIds.has(data.agentId) ? data.agentId : undefined));
    }
    if (data.skillIds) {
      data.skillIds = remapIds(
        data.skillIds,
        ctx.maps.skillIdMap,
        ctx.owned.skillIds,
      );
    }
    if (data.subagentIds) {
      data.subagentIds = remapIds(
        data.subagentIds,
        ctx.maps.agentIdMap,
        subagentFallback,
      );
    }
    if (data.knowledgeBaseIds) {
      data.knowledgeBaseIds = data.knowledgeBaseIds.filter((id) => {
        if (ctx.owned.kbIds.has(id)) return true;
        ctx.strippedKbRefs += 1;
        return false;
      });
    }
    data.mcpServerIds = remapIds(
      data.mcpServerIds,
      ctx.maps.mcpServerIdMap,
      ctx.owned.mcpServerIds,
    );
    data.toolIds = remapToolIds(
      data.toolIds,
      ctx.maps.mcpServerIdMap,
      ctx.owned.mcpServerIds,
    );
  }

  return data;
}
