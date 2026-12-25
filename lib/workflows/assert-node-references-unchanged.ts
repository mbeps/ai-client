import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { WorkflowNode } from "@/types/workflows/workflow";

function normalizeIds(ids: string[] | undefined): string[] {
  return [...new Set(ids ?? [])].sort();
}

function serializeNodeReferences(node: WorkflowNode): string {
  const data = node.data;
  switch (data.kind) {
    case "ai_step":
      return JSON.stringify({
        agentId: data.agentId ?? null,
        modelId: data.modelId ?? null,
        mcpServerIds: normalizeIds(data.mcpServerIds),
        toolIds: normalizeIds(data.toolIds),
        knowledgeBaseIds: normalizeIds(data.knowledgeBaseIds),
        skillMode: data.skillMode ?? "inherit",
        skillIds: normalizeIds(data.skillIds),
        subagentIds: normalizeIds(data.subagentIds),
      });
    case "if_condition":
    case "filter":
      return JSON.stringify({
        modelId: data.modelId ?? null,
      });
    default:
      return "{}";
  }
}

function hasNonEmptyNodeReferences(node: WorkflowNode): boolean {
  const data = node.data;
  switch (data.kind) {
    case "ai_step":
      return Boolean(
        data.agentId ||
          data.modelId ||
          (data.mcpServerIds?.length ?? 0) > 0 ||
          (data.toolIds?.length ?? 0) > 0 ||
          (data.knowledgeBaseIds?.length ?? 0) > 0 ||
          (data.skillIds?.length ?? 0) > 0 ||
          (data.subagentIds?.length ?? 0) > 0 ||
          (data.skillMode && data.skillMode !== "inherit"),
      );
    case "if_condition":
    case "filter":
      return Boolean(data.modelId);
    default:
      return false;
  }
}

/**
 * Ensures non-owner workflow editors do not add, remove, or alter owner-scoped
 * references (agents, models, MCP servers, tools, KBs, skills, subagents) or
 * schedule triggers inside the workflow graph.
 */
export function assertWorkflowNodeReferencesUnchanged(
  existingNodes: WorkflowNode[],
  nextNodes: WorkflowNode[],
): Result<true, CommonError> {
  const existingById = new Map(existingNodes.map((n) => [n.id, n]));
  const seenExistingScheduleIds = new Set<string>();

  for (const existing of existingNodes) {
    if (existing.data.kind === "schedule_trigger") {
      seenExistingScheduleIds.add(existing.id);
    }
  }

  const nextScheduleIds = new Set<string>();
  for (const nextNode of nextNodes) {
    const existing = existingById.get(nextNode.id);
    if (nextNode.data.kind === "schedule_trigger") {
      nextScheduleIds.add(nextNode.id);
      if (
        existing?.data.kind !== "schedule_trigger" ||
        JSON.stringify(existing.data) !== JSON.stringify(nextNode.data)
      ) {
        return fail({
          code: ERROR_CODE.FORBIDDEN,
          message: "Forbidden Fields: schedule_trigger",
        });
      }
      continue;
    }

    if (!existing) {
      if (hasNonEmptyNodeReferences(nextNode)) {
        return fail({
          code: ERROR_CODE.FORBIDDEN,
          message: "Forbidden Fields: node references",
        });
      }
      continue;
    }

    if (existing.type !== nextNode.type) {
      if (
        hasNonEmptyNodeReferences(existing) ||
        hasNonEmptyNodeReferences(nextNode)
      ) {
        return fail({
          code: ERROR_CODE.FORBIDDEN,
          message: "Forbidden Fields: node references",
        });
      }
      continue;
    }

    if (
      serializeNodeReferences(existing) !== serializeNodeReferences(nextNode)
    ) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "Forbidden Fields: node references",
      });
    }
  }

  for (const scheduleId of seenExistingScheduleIds) {
    if (!nextScheduleIds.has(scheduleId)) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "Forbidden Fields: schedule_trigger",
      });
    }
  }

  return ok(true);
}
