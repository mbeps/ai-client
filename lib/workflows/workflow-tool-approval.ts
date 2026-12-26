import type { ModelMessage, ToolSet } from "ai";
import {
  buildToolApproval,
  isToolBlockedByUserPolicy,
} from "@/config/tool-approval";
import type {
  PendingApproval,
  ToolApprovalMap,
  ToolPermissionMode,
} from "@/types/tool/approval";
import type {
  AiStepNodeData,
  ArtifactCanvasType,
  WorkflowApprovalConfig,
} from "@/types/workflows/workflow";

/** Optional per-user tool policy maps applied when resolving workflow approval modes. */
interface WorkflowToolApprovalPolicies {
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  autoApprovedMcpToolsByServer?: Record<string, string[]>;
  blockedMcpToolsByServer?: Record<string, string[]>;
}

/** Returns `true` if a tool name is automatically approved by the workflow approval policy. */
function isAutoApprovedTool(
  autoSet: Set<string>,
  name: string,
  source: string | undefined,
  serverId: string | undefined,
  rawName: string | undefined,
): boolean {
  if (autoSet.has(name) || (rawName !== undefined && autoSet.has(rawName))) {
    return true;
  }
  const prefixes = [source, source?.toLowerCase(), serverId].filter(
    (p): p is string => Boolean(p),
  );
  for (const prefix of prefixes) {
    if (autoSet.has(`${prefix}:tool:${name}`)) return true;
    if (rawName !== undefined && autoSet.has(`${prefix}:tool:${rawName}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves the effective per-tool approval map for an AI step node by combining
 * node-level override (`inherit` / `auto` / `ask`), workflow-level `approvalConfig`,
 * and acting-user tool policies (internal overrides + MCP auto-approve/block lists).
 */
export function resolveWorkflowToolApprovalMap(
  toolNames: readonly string[],
  nodeMode: AiStepNodeData["toolApprovalMode"],
  approvalConfig: WorkflowApprovalConfig,
  toolSourceMap: Record<string, string>,
  toolServerIdMap?: Record<string, string>,
  toolRawNameMap?: Record<string, string>,
  policies?: WorkflowToolApprovalPolicies,
): ToolApprovalMap {
  const effectiveMode =
    !nodeMode || nodeMode === "inherit"
      ? approvalConfig.toolApprovalMode
      : nodeMode;

  const map = buildToolApproval(toolNames, effectiveMode, {
    internalToolOverrides: policies?.internalToolOverrides,
    autoApprovedMcpToolsByServer: policies?.autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer: policies?.blockedMcpToolsByServer,
    toolServerIdMap,
    toolRawNameMap,
  });

  if (effectiveMode === "ask" && "delegate_task" in map) {
    map.delegate_task = "user-approval";
  }

  if (effectiveMode === "ask" && approvalConfig.autoApprovedTools.length > 0) {
    const autoSet = new Set(approvalConfig.autoApprovedTools);
    for (const name of toolNames) {
      if (
        policies &&
        isToolBlockedByUserPolicy({
          toolName: name,
          source: toolSourceMap[name],
          serverId: toolServerIdMap?.[name],
          rawName: toolRawNameMap?.[name],
          internalToolOverrides: policies.internalToolOverrides,
          blockedMcpToolsByServer: policies.blockedMcpToolsByServer,
        })
      ) {
        continue;
      }
      if (
        isAutoApprovedTool(
          autoSet,
          name,
          toolSourceMap[name],
          toolServerIdMap?.[name],
          toolRawNameMap?.[name],
        )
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
      execute: async (args: Record<string, unknown>, opts?: unknown) => {
        // Prevent coercing spreadsheet payloads into broken UI specs when UI is enforced.
        const shouldSkipUiCoercion =
          enforcedType === "ui" && args.sheets !== undefined;
        return manageArtifact.execute!(
          shouldSkipUiCoercion ? args : { ...args, type: enforcedType },
          opts,
        );
      },
    } as ToolSet[string],
  };
}

/** Indexes tool call and tool result parts from model response messages by call ID. */
function indexResponseToolParts(responseMessages: ModelMessage[]) {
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

  return { toolCallsById, answeredApprovalIds };
}

/** Collects tool calls that require explicit user approval before execution. */
function collectPendingApprovals(params: {
  responseMessages: ModelMessage[];
  toolCallsById: Map<string, { toolName: string; input: unknown }>;
  answeredApprovalIds: Set<string>;
  toolSourceMap: Record<string, string>;
  toolServerIdMap?: Record<string, string>;
}) {
  const {
    responseMessages,
    toolCallsById,
    answeredApprovalIds,
    toolSourceMap,
    toolServerIdMap,
  } = params;
  const pendingApprovals: PendingApproval[] = [];
  const pendingApprovalIds = new Set<string>();
  const pendingToolCallIds = new Set<string>();

  for (const msg of responseMessages) {
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
    for (const part of msg.content) {
      if (part.type !== "tool-approval-request") continue;
      if ((part as { isAutomatic?: boolean }).isAutomatic === true) continue;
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

  return { pendingApprovals, pendingApprovalIds, pendingToolCallIds };
}

/** Removes unresolved approval-request parts from a message part list. */
function stripPendingApprovalParts(
  responseMessages: ModelMessage[],
  pendingApprovalIds: Set<string>,
  pendingToolCallIds: Set<string>,
): ModelMessage[] {
  const strippedResponseMessages: ModelMessage[] = [];
  for (const msg of responseMessages) {
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) {
      strippedResponseMessages.push(msg);
      continue;
    }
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
  }
  return strippedResponseMessages;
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

  const { toolCallsById, answeredApprovalIds } =
    indexResponseToolParts(responseMessages);

  const { pendingApprovals, pendingApprovalIds, pendingToolCallIds } =
    collectPendingApprovals({
      responseMessages,
      toolCallsById,
      answeredApprovalIds,
      toolSourceMap,
      toolServerIdMap,
    });

  if (pendingApprovals.length === 0) {
    return { pendingApprovals: [], approvalMessages: [] };
  }

  const strippedResponseMessages = stripPendingApprovalParts(
    responseMessages,
    pendingApprovalIds,
    pendingToolCallIds,
  );

  return {
    pendingApprovals,
    approvalMessages: [...priorMessages, ...strippedResponseMessages],
  };
}
