import { REDACTED_HEADER_VALUE } from "@/config/workflow-redaction";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { redactUrlCredentials } from "@/lib/workflows/redact-url-credentials";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { WorkflowNode } from "@/types/workflows/workflow";

/** Returns a sorted, deduplicated copy of an optional ID array for stable comparison. */
function normalizeIds(ids: string[] | undefined): string[] {
  return [...new Set(ids ?? [])].sort();
}

/** Serializes a node's protected resource references into a deterministic comparison key. */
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

/** Returns `true` if a workflow node references any protected external resources. */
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
    case "http_request":
      return data.headers.length > 0;
    default:
      return false;
  }
}

/** Narrowed workflow node data for `schedule_trigger` nodes. */
type ScheduleTriggerData = Extract<
  WorkflowNode["data"],
  { kind: "schedule_trigger" }
>;
/** Narrowed workflow node data for `webhook_trigger` nodes. */
type WebhookTriggerData = Extract<
  WorkflowNode["data"],
  { kind: "webhook_trigger" }
>;
/** Narrowed workflow node data for `http_request` nodes. */
type HttpRequestData = Extract<WorkflowNode["data"], { kind: "http_request" }>;

/** Returns `true` if a schedule trigger's protected settings are unchanged. */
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

/** Returns `true` if a webhook trigger's protected settings are unchanged. */
function isWebhookTriggerUnchanged(
  existing: WebhookTriggerData,
  next: WebhookTriggerData,
): boolean {
  return (
    existing.variableName === next.variableName &&
    (existing.secretHeaderName ?? "") === (next.secretHeaderName ?? "") &&
    (existing.samplePayload ?? "") === (next.samplePayload ?? "")
  );
}

/** Returns `true` if an HTTP request node's protected headers/auth fields are unchanged. */
function isHttpRequestProtectedUnchanged(
  existing: HttpRequestData,
  next: HttpRequestData,
): boolean {
  if (existing.headers.length !== next.headers.length) {
    return false;
  }
  const redactedUrl = redactUrlCredentials(existing.url);
  if (redactedUrl !== existing.url) {
    if (next.url !== redactedUrl) {
      return false;
    }
  } else if (existing.headers.length > 0 && existing.url !== next.url) {
    return false;
  }
  return existing.headers.every(
    (header, idx) =>
      next.headers[idx]?.key === header.key &&
      next.headers[idx]?.value === REDACTED_HEADER_VALUE,
  );
}

/** Constructs a `FORBIDDEN` error result naming the protected field that changed. */
function forbiddenFields(field: string): Result<true, CommonError> {
  return fail({
    code: ERROR_CODE.FORBIDDEN,
    message: `Forbidden Fields: ${field}`,
  });
}

/** Returns a human-readable label identifying a workflow node in error messages. */
function nodeReferenceLabel(node: WorkflowNode): string {
  return node.data.kind === "http_request"
    ? "http_request headers"
    : "node references";
}

/** Checks whether a node's protected references changed between existing and incoming graphs. */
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

  if (nextNode.data.kind === "webhook_trigger") {
    if (
      existing?.data.kind !== "webhook_trigger" ||
      !isWebhookTriggerUnchanged(existing.data, nextNode.data)
    ) {
      return forbiddenFields("webhook_trigger");
    }
    return ok(true);
  }

  if (!existing) {
    return hasNonEmptyNodeReferences(nextNode)
      ? forbiddenFields(nodeReferenceLabel(nextNode))
      : ok(true);
  }

  if (existing.type !== nextNode.type) {
    return hasNonEmptyNodeReferences(existing) ||
      hasNonEmptyNodeReferences(nextNode)
      ? forbiddenFields("node references")
      : ok(true);
  }

  if (
    existing.data.kind === "http_request" &&
    nextNode.data.kind === "http_request"
  ) {
    return isHttpRequestProtectedUnchanged(existing.data, nextNode.data)
      ? ok(true)
      : forbiddenFields("http_request headers");
  }

  return serializeNodeReferences(existing) !== serializeNodeReferences(nextNode)
    ? forbiddenFields("node references")
    : ok(true);
}

/**
 * Ensures non-owner workflow editors do not add, remove, or alter owner-scoped
 * references (agents, models, MCP servers, tools, KBs, skills, subagents),
 * schedule triggers, webhook triggers, or `http_request` headers/URLs (when
 * headers are configured) inside the workflow graph.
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
    if (existing.data.kind === "webhook_trigger") {
      return forbiddenFields("webhook_trigger");
    }
    if (hasNonEmptyNodeReferences(existing)) {
      return forbiddenFields(nodeReferenceLabel(existing));
    }
  }

  return ok(true);
}
