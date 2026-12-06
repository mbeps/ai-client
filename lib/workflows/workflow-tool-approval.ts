import type { ModelMessage, ToolSet } from "ai";
import { buildToolApproval } from "@/config/tool-approval";
import type {
  ApprovalDecision,
  PendingApproval,
  ToolApprovalMap,
} from "@/types/tool/approval";
import type {
  AiStepNodeData,
  ArtifactCanvasType,
  WorkflowApprovalConfig,
} from "@/types/workflows/workflow";

/** Durable resume state passed back into `executeAiStepNode` after user approval. */
export interface WorkflowApprovalResume {
  messages: ModelMessage[];
  pendingApprovals: PendingApproval[];
  decisions: ApprovalDecision[];
}

/**
 * Resolves the effective per-tool approval map for an AI step node by combining
 * node-level override (`inherit` / `auto` / `ask`) with workflow-level `approvalConfig`.
 */
export function resolveWorkflowToolApprovalMap(
  toolNames: readonly string[],
  nodeMode: AiStepNodeData["toolApprovalMode"],
  approvalConfig: WorkflowApprovalConfig,
  toolSourceMap: Record<string, string>,
  toolServerIdMap?: Record<string, string>,
  toolRawNameMap?: Record<string, string>,
): ToolApprovalMap {
  const effectiveMode =
    !nodeMode || nodeMode === "inherit"
      ? approvalConfig.toolApprovalMode
      : nodeMode;

  const map = buildToolApproval(toolNames, effectiveMode);

  if (effectiveMode === "ask" && "delegate_task" in map) {
    map.delegate_task = "user-approval";
  }

  if (effectiveMode === "ask" && approvalConfig.autoApprovedTools.length > 0) {
    const autoSet = new Set(approvalConfig.autoApprovedTools);
    for (const name of toolNames) {
      const source = toolSourceMap[name];
      const sourceLower = source?.toLowerCase();
      const serverId = toolServerIdMap?.[name];
      const rawName = toolRawNameMap?.[name];
      if (
        autoSet.has(name) ||
        (rawName !== undefined && autoSet.has(rawName)) ||
        (source &&
          (autoSet.has(`${source}:tool:${name}`) ||
            (sourceLower !== undefined &&
              autoSet.has(`${sourceLower}:tool:${name}`)) ||
            (rawName !== undefined &&
              (autoSet.has(`${source}:tool:${rawName}`) ||
                (sourceLower !== undefined &&
                  autoSet.has(`${sourceLower}:tool:${rawName}`)))))) ||
        (serverId &&
          (autoSet.has(`${serverId}:tool:${name}`) ||
            (rawName !== undefined &&
              autoSet.has(`${serverId}:tool:${rawName}`))))
      ) {
        map[name] = "not-applicable";
      }
    }
  }

  return map;
}

/**
 * Wraps `manage_artifact` when an explicit canvas output type is enforced so that
 * any generated artifact is normalized to the required `ArtifactCanvasType`.
 */
export function applyCanvasToolEnforcement(
  tools: ToolSet,
  enforcedType: ArtifactCanvasType | null,
): ToolSet {
  const manageArtifact = tools.manage_artifact as
    | { execute?: (args: Record<string, unknown>, opts?: unknown) => unknown }
    | undefined;
  if (!enforcedType || !manageArtifact?.execute) {
    return tools;
  }

  return {
    ...tools,
    manage_artifact: {
      ...manageArtifact,
      execute: async (args: Record<string, unknown>, opts?: unknown) =>
        manageArtifact.execute!({ ...args, type: enforcedType }, opts),
    } as ToolSet[string],
  };
}

/**
 * Extracts unanswered `tool-approval-request` parts from AI SDK 7
 * `result.responseMessages` (all steps) and builds `approvalMessages`
 * suitable for `buildApprovalResumeMessages` on resume.
 */
export function extractWorkflowPendingApprovals(params: {
  priorMessages: ModelMessage[];
  responseMessages: ModelMessage[];
  toolSourceMap: Record<string, string>;
  toolServerIdMap?: Record<string, string>;
}): {
  pendingApprovals: PendingApproval[];
  approvalMessages: ModelMessage[];
} {
  const { priorMessages, responseMessages, toolSourceMap, toolServerIdMap } =
    params;

  const toolCallsById = new Map<string, { toolName: string; input: unknown }>();
  const answeredApprovalIds = new Set<string>();

  for (const msg of responseMessages) {
    if (!Array.isArray(msg.content)) continue;
    for (const part of msg.content) {
      if (part.type === "tool-call") {
        toolCallsById.set(part.toolCallId, {
          toolName: part.toolName,
          input: part.input,
        });
      } else if (part.type === "tool-approval-response") {
        answeredApprovalIds.add(part.approvalId);
      }
    }
  }

  const pendingApprovals: PendingApproval[] = [];
  const pendingApprovalIds = new Set<string>();
  const pendingToolCallIds = new Set<string>();

  for (const msg of responseMessages) {
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
    for (const part of msg.content) {
      if (part.type !== "tool-approval-request") continue;
      if (answeredApprovalIds.has(part.approvalId)) continue;

      const call = toolCallsById.get(part.toolCallId);
      const toolName = call?.toolName ?? "unknown";
      pendingApprovalIds.add(part.approvalId);
      pendingToolCallIds.add(part.toolCallId);
      pendingApprovals.push({
        approvalId: part.approvalId,
        toolCallId: part.toolCallId,
        toolName,
        serverName: toolSourceMap[toolName],
        serverId: toolServerIdMap?.[toolName],
        args: call?.input ?? {},
        ...(part.reason !== undefined ? { reason: part.reason } : {}),
        signature: (part as { signature?: string }).signature ?? "",
      });
    }
  }

  if (pendingApprovals.length === 0) {
    return { pendingApprovals: [], approvalMessages: [] };
  }

  const strippedResponseMessages: ModelMessage[] = [];
  for (let i = 0; i < responseMessages.length; i++) {
    const msg = responseMessages[i];
    const isLast = i === responseMessages.length - 1;
    if (isLast && msg.role === "assistant" && Array.isArray(msg.content)) {
      const filteredContent = msg.content.filter((part) => {
        if (
          part.type === "tool-approval-request" &&
          pendingApprovalIds.has(part.approvalId)
        ) {
          return false;
        }
        if (
          part.type === "tool-call" &&
          pendingToolCallIds.has(part.toolCallId)
        ) {
          return false;
        }
        return true;
      });
      if (filteredContent.length > 0) {
        strippedResponseMessages.push({
          ...msg,
          content: filteredContent,
        } as ModelMessage);
      }
    } else {
      strippedResponseMessages.push(msg);
    }
  }

  return {
    pendingApprovals,
    approvalMessages: [...priorMessages, ...strippedResponseMessages],
  };
}
