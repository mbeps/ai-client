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

type ScheduleTriggerData = Extract<
  WorkflowNode["data"],
  { kind: "schedule_trigger" }
>;

function isScheduleTriggerUnchanged(
  existing: ScheduleTriggerData,
  next: ScheduleTriggerData,
): boolean {
  return (
    existing.variableName === next.variableName &&
    existing.cronExpression === next.cronExpression &&
    existing.timezone === next.timezone &&
    existing.enabled === next.enabled &&
    (existing.samplePayload ?? "") === (next.samplePayload ?? "")
  );
}

function forbiddenFields(field: string): Result<true, CommonError> {
  return fail({
    code: ERROR_CODE.FORBIDDEN,
    message: `Forbidden Fields: ${field}`,
  });
}

function checkNodeReferenceChange(
  existing: WorkflowNode | undefined,
  nextNode: WorkflowNode,
): Result<true, CommonError> {
  if (nextNode.data.kind === "schedule_trigger") {
    if (
      existing?.data.kind !== "schedule_trigger" ||
      !isScheduleTriggerUnchanged(existing.data, nextNode.data)
    ) {
      return forbiddenFields("schedule_trigger");
    }
    return ok(true);
  }

  if (!existing) {
    return hasNonEmptyNodeReferences(nextNode)
      ? forbiddenFields("node references")
      : ok(true);
  }

  if (existing.type !== nextNode.type) {
    return hasNonEmptyNodeReferences(existing) ||
      hasNonEmptyNodeReferences(nextNode)
      ? forbiddenFields("node references")
      : ok(true);
  }

  return serializeNodeReferences(existing) !== serializeNodeReferences(nextNode)
    ? forbiddenFields("node references")
    : ok(true);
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
  const nextIds = new Set(nextNodes.map((n) => n.id));

  for (const nextNode of nextNodes) {
    const check = checkNodeReferenceChange(
      existingById.get(nextNode.id),
      nextNode,
    );
    if (!check.ok) return check;
  }

  for (const existing of existingNodes) {
    if (nextIds.has(existing.id)) continue;
    if (existing.data.kind === "schedule_trigger") {
      return forbiddenFields("schedule_trigger");
    }
    if (hasNonEmptyNodeReferences(existing)) {
      return forbiddenFields("node references");
    }
  }

  return ok(true);
}
