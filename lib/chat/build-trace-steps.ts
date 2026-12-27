import { resolveBuiltInAgentByRoleOrId } from "@/config/built-in-agents";
import type { ToolCall } from "@/types/chat/tool-call";
import type { ToolResult } from "@/types/chat/tool-result";
import type {
  BuildTraceStepsParams,
  TraceStep,
} from "@/types/lib/chat/build-trace-steps";
import type { PendingApproval } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Returns true when a tool result represents an explicit user approval denial (`denied: true`).
 * Never classifies arbitrary error text strings as denials.
 */
export function isDeniedToolResult(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  return (result as Record<string, unknown>).denied === true;
}

/**
 * Returns true when a tool result object represents an error (`error` or `isError: true`).
 */
export function isErrorResult(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  const obj = result as Record<string, unknown>;
  return obj.error !== undefined || obj.isError === true;
}

/**
 * Safely parses tool arguments from an object or JSON string into a plain record.
 */
function parseArgsObject(args: unknown): Record<string, unknown> {
  if (args && typeof args === "object") {
    return args as Record<string, unknown>;
  }
  if (typeof args === "string") {
    try {
      const parsed = JSON.parse(args);
      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Ignore parse failure
    }
  }
  return {};
}

/**
 * Extracts subagent delegation parameters from tool call arguments.
 * Prioritizes explicit `agent` and enriched `agentId`/`agentName` fields over `role`
 * so custom subagent delegations are not overwritten when models also supply a fallback role.
 *
 * @param args - Raw tool call arguments from streaming or persisted state
 * @returns Normalized subagent role, agentId, agentName, taskBrief, and inputData
 * @author Maruf Bepary
 */
function extractSubagentParams(args: unknown): {
  role: string;
  agentId?: string;
  agentName?: string;
  taskBrief: string;
  inputData?: string;
} {
  const obj = parseArgsObject(args);
  const rawAgent =
    typeof obj.agent === "string" && obj.agent.trim()
      ? obj.agent.trim()
      : undefined;
  const rawRole =
    typeof obj.role === "string" && obj.role.trim()
      ? obj.role.trim()
      : undefined;
  const explicitAgentId =
    typeof obj.agentId === "string" && obj.agentId.trim()
      ? obj.agentId.trim()
      : undefined;
  const agentId = explicitAgentId ?? rawAgent;
  const role = rawAgent ?? rawRole ?? "worker";
  const resolvedBuiltIn = rawAgent
    ? resolveBuiltInAgentByRoleOrId(rawAgent)
    : rawRole
      ? resolveBuiltInAgentByRoleOrId(rawRole)
      : undefined;
  const isUuid =
    rawAgent !== undefined &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      rawAgent,
    );
  const agentName =
    typeof obj.agentName === "string" && obj.agentName.trim()
      ? obj.agentName.trim()
      : (resolvedBuiltIn?.name ?? (rawAgent && !isUuid ? rawAgent : undefined));
  const taskBrief =
    typeof obj.taskBrief === "string" && obj.taskBrief
      ? obj.taskBrief
      : typeof obj.task === "string" && obj.task
        ? obj.task
        : "Task execution";
  const inputData =
    typeof obj.inputData === "string"
      ? obj.inputData
      : typeof obj.input === "string"
        ? obj.input
        : undefined;

  return { role, agentId, agentName, taskBrief, inputData };
}

/**
 * Maps execution status and result presence to a trace step state.
 */
function resolveStepState(
  isRunning: boolean,
  result: unknown,
): "running" | "done" | "error" | "denied" {
  if (isRunning) return "running";
  if (isDeniedToolResult(result)) return "denied";
  if (result === undefined || isErrorResult(result)) return "error";
  return "done";
}

/**
 * Parameters for constructing a tool or delegated subagent trace step.
 */
interface CreateToolOrSubagentStepParams {
  key: string;
  toolCallId: string;
  toolName: string;
  serverName?: string;
  args: unknown;
  result?: unknown;
  state: "running" | "done" | "error" | "denied";
}

/**
 * Creates a `TraceStep` discriminated as either `subagent` (`delegate_task`) or `tool`.
 */
function createToolOrSubagentStep({
  key,
  toolCallId,
  toolName,
  serverName,
  args,
  result,
  state,
}: CreateToolOrSubagentStepParams): TraceStep {
  if (toolName === "delegate_task") {
    const { role, agentId, agentName, taskBrief, inputData } =
      extractSubagentParams(args);
    return {
      kind: "subagent",
      key,
      toolCallId,
      role,
      ...(agentId ? { agentId } : {}),
      ...(agentName ? { agentName } : {}),
      taskBrief,
      inputData,
      result,
      state,
    };
  }

  return {
    kind: "tool",
    key,
    toolCallId,
    toolName,
    serverName,
    isMcp: Boolean(serverName),
    args,
    result,
    state,
  };
}

/**
 * Converts active in-flight tool call states into trace steps.
 */
function buildActiveTraceSteps(activeToolCalls: ToolCallState[]): TraceStep[] {
  const steps: TraceStep[] = [];
  for (const tc of activeToolCalls) {
    const isRunning = tc.status === "calling";
    const state = resolveStepState(isRunning, tc.result);
    steps.push(
      createToolOrSubagentStep({
        key: `active-${tc.toolCallId}`,
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        serverName: tc.serverName,
        args: tc.args,
        result: tc.result,
        state,
      }),
    );
  }
  return steps;
}

/**
 * Reconstructs trace steps from persisted tool calls, results, and pending approvals.
 */
function buildPersistedTraceSteps(
  toolCalls: ToolCall[],
  toolResults?: ToolResult[],
  pendingApprovals?: PendingApproval[],
): TraceStep[] {
  const steps: TraceStep[] = [];
  const resultsMap = new Map<string, ToolResult>();
  if (toolResults) {
    for (const tr of toolResults) {
      resultsMap.set(tr.toolCallId, tr);
    }
  }
  const pendingToolCallIds = new Set(
    (pendingApprovals ?? []).map((p) => p.toolCallId),
  );
  const hasPendingSubagentApproval =
    pendingApprovals?.some((p) => Boolean(p.subagentId)) ?? false;

  for (const tc of toolCalls) {
    const tr = resultsMap.get(tc.toolCallId);
    const serverName = tc.serverName ?? tr?.serverName;
    const result = tr?.result;
    const isPaused =
      result === undefined &&
      (pendingToolCallIds.has(tc.toolCallId) ||
        (tc.toolName === "delegate_task" && hasPendingSubagentApproval));
    const state = resolveStepState(isPaused, result);

    steps.push(
      createToolOrSubagentStep({
        key: `persisted-${tc.toolCallId}`,
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        serverName,
        args: tc.args,
        result,
        state,
      }),
    );
  }
  const seenToolCallIds = new Set(toolCalls.map((call) => call.toolCallId));
  for (const approval of pendingApprovals ?? []) {
    if (approval.subagentId || seenToolCallIds.has(approval.toolCallId))
      continue;
    steps.push(
      createToolOrSubagentStep({
        key: `persisted-pending-${approval.toolCallId}`,
        toolCallId: approval.toolCallId,
        toolName: approval.toolName,
        serverName: approval.serverName,
        args: approval.args,
        state: "running",
      }),
    );
  }
  return steps;
}

/**
 * Normalizes streaming state and persisted message metadata into a uniform sequence of trace steps.
 *
 * @param params - Generation parameters including reasoning, active streaming tools, or persisted tools
 * @returns Ordered array of trace steps to render inside a Trace container
 * @author Maruf Bepary
 */
export function buildTraceSteps({
  reasoning,
  isStreamingReasoning,
  activeToolCalls,
  toolCalls,
  toolResults,
  pendingApprovals,
}: BuildTraceStepsParams): TraceStep[] {
  const steps: TraceStep[] = [];

  const text = reasoning ?? "";
  const runningReasoning = Boolean(isStreamingReasoning);
  if (text.trim().length > 0 || runningReasoning) {
    steps.push({
      kind: "reasoning",
      key: "reasoning",
      text,
      running: runningReasoning,
    });
  }

  if (activeToolCalls && activeToolCalls.length > 0) {
    steps.push(...buildActiveTraceSteps(activeToolCalls));
    return steps;
  }

  if (toolCalls?.length || pendingApprovals?.length) {
    steps.push(
      ...buildPersistedTraceSteps(
        toolCalls ?? [],
        toolResults,
        pendingApprovals,
      ),
    );
  }

  return steps;
}
