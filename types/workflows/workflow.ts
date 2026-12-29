import { ARTIFACT_TYPES } from "@/config/artifacts";
import { FORBIDDEN_UI_STATE_KEYS } from "@/config/ui-templates";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { ArtifactType } from "@/types/config/artifacts";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type { SharedAccess } from "@/types/sharing/shared-access";
import type { PendingApproval } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Supported visual DAG node types.
 */
export type WorkflowNodeType =
  | "manual_trigger"
  | "webhook_trigger"
  | "schedule_trigger"
  | "ai_step"
  | "if_condition"
  | "http_request"
  | "loop"
  | "filter"
  | "render_ui";

/**
 * Supported Canvas artifact output formats for workflows.
 */
export type ArtifactCanvasType = ArtifactType;

/**
 * Workflow-level Artifact Canvas configuration.
 */
export interface WorkflowCanvasConfig {
  enabled: boolean;
  allowedTypes: ArtifactCanvasType[];
  defaultType?: ArtifactCanvasType | "any";
  sharedCanvas?: boolean;
}

/**
 * Workflow-level review & tool approval configuration.
 */
export interface WorkflowApprovalConfig {
  defaultReviewGate: "none" | "before" | "after";
  toolApprovalMode: "auto" | "ask";
  autoApprovedTools: string[];
}

/**
 * Default Canvas configuration for new workflows.
 */
export const DEFAULT_WORKFLOW_CANVAS_CONFIG: WorkflowCanvasConfig = {
  enabled: true,
  allowedTypes: [...ARTIFACT_TYPES],
  defaultType: "any",
  sharedCanvas: true,
};

/**
 * Default Approval configuration for new workflows.
 */
export const DEFAULT_WORKFLOW_APPROVAL_CONFIG: WorkflowApprovalConfig = {
  defaultReviewGate: "none",
  toolApprovalMode: "auto",
  autoApprovedTools: [],
};

/**
 * Node data for a Manual Trigger entry point.
 */
export interface ManualTriggerNodeData {
  kind: "manual_trigger";
  variableName: string;
}

/**
 * Node data for an HTTP Webhook Trigger entry point.
 */
export interface WebhookTriggerNodeData {
  kind: "webhook_trigger";
  variableName: string;
  secretHeaderName?: string;
  samplePayload?: string;
}

/**
 * Node data for a recurring cron-based Schedule Trigger entry point.
 */
export interface ScheduleTriggerNodeData {
  kind: "schedule_trigger";
  variableName: string;
  cronExpression: string;
  timezone: string;
  enabled: boolean;
  samplePayload?: string;
}

/**
 * Reserved context keys on AI step outputs that user-defined structured output
 * fields cannot shadow.
 */
export const RESERVED_STRUCTURED_OUTPUT_FIELDS: ReadonlySet<string> = new Set([
  "text",
  "data",
  "artifact",
  "outputAttachmentId",
  ...FORBIDDEN_UI_STATE_KEYS,
]);

/**
 * Supported field types for structured JSON output on an AI Step node.
 */
export type StructuredOutputFieldType =
  | "string"
  | "number"
  | "boolean"
  | "string_array"
  | "number_array"
  | "object_array";

/**
 * Nested subfield definition for `object_array` structured output fields.
 */
export interface StructuredOutputSubfield {
  id: string;
  name: string;
  type: "string" | "number" | "boolean";
  description?: string;
  required: boolean;
}

/**
 * Top-level field definition for structured JSON output on an AI Step node.
 */
export interface StructuredOutputField {
  id: string;
  name: string;
  type: StructuredOutputFieldType;
  description?: string;
  required: boolean;
  itemFields?: StructuredOutputSubfield[];
}

/**
 * Visual structured JSON output schema attached to an AI Step node.
 */
export interface StructuredOutputSchema {
  fields: StructuredOutputField[];
}

/**
 * Node data for an AI Step execution node.
 */
export interface AiStepNodeData {
  kind: "ai_step";
  variableName: string;
  agentId?: string;
  prompt: string;
  modelId?: string;
  reasoningEffort?: ReasoningEffort;
  mcpServerIds: string[];
  toolIds: string[];
  knowledgeBaseIds?: string[];
  skillMode?: "inherit" | SkillMode;
  skillIds?: string[];
  subagentIds?: string[];
  requiresReview: boolean;
  reviewTiming?: "before" | "after";
  toolApprovalMode?: "inherit" | "auto" | "ask";
  canvasMode?: "inherit" | "disabled" | "any" | ArtifactCanvasType;
  outputMode?: "text" | "structured" | "canvas";
  structuredOutputSchema?: StructuredOutputSchema;
}

/**
 * Supported operators for deterministic `If` condition rules.
 */
export type IfConditionOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with"
  | "regex"
  | "gt"
  | "lt"
  | "is_empty"
  | "is_not_empty";

/**
 * Deterministic rule evaluated by an `if_condition` node.
 */
export interface IfConditionRule {
  id: string;
  leftTemplate: string;
  operator: IfConditionOperator;
  rightValue?: string;
}

/**
 * Node data for a conditional branching (`If`) node.
 */
export interface IfConditionNodeData {
  kind: "if_condition";
  variableName: string;
  evaluationMode: "deterministic" | "llm" | "hybrid";
  logic: "and" | "or";
  rules: IfConditionRule[];
  llmConditionPrompt?: string;
  modelId?: string;
  reasoningEffort?: ReasoningEffort;
}

/**
 * Node data for an outbound HTTP Request node.
 */
export interface HttpRequestNodeData {
  kind: "http_request";
  variableName: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  headers: Array<{ key: string; value: string }>;
  body?: string;
  timeoutMs?: number;
  requiresReview?: boolean;
}

/**
 * Node data for a Filter flow-control node.
 */
export interface FilterNodeData {
  kind: "filter";
  variableName: string;
  itemsTemplate: string;
  evaluationMode: "deterministic" | "llm";
  logic: "and" | "or";
  rules: IfConditionRule[];
  llmFilterPrompt?: string;
  modelId?: string;
  reasoningEffort?: ReasoningEffort;
  continueWhenEmpty?: boolean;
}

/**
 * Node data for a Loop flow-control node.
 */
export interface LoopNodeData {
  kind: "loop";
  variableName: string;
  mode: "for_each" | "count";
  itemsTemplate?: string;
  count?: number;
  maxIterations: number;
}

/**
 * Single typed state binding mapping a template state key to a mustache expression.
 */
export interface RenderUiStateBinding {
  key: string;
  valueTemplate: string;
}

/**
 * Node data for a deterministic `render_ui` template rendering node (zero LLM calls).
 */
export interface RenderUiNodeData {
  kind: "render_ui";
  variableName: string;
  templateName: string;
  title?: string;
  stateBindings: RenderUiStateBinding[];
  waitForInput?: boolean;
}

/**
 * Discriminated union of all workflow node payloads.
 */
export type WorkflowNodeData =
  | ManualTriggerNodeData
  | WebhookTriggerNodeData
  | ScheduleTriggerNodeData
  | AiStepNodeData
  | IfConditionNodeData
  | HttpRequestNodeData
  | FilterNodeData
  | LoopNodeData
  | RenderUiNodeData;

/**
 * Canvas node position in React Flow coordinates.
 */
export interface WorkflowNodePosition {
  x: number;
  y: number;
}

/**
 * Persisted or client-side workflow node definition.
 */
export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  name: string;
  position: WorkflowNodePosition;
  data: WorkflowNodeData;
}

/**
 * Persisted or client-side directed edge connecting two workflow nodes.
 */
export interface WorkflowEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  sourceHandle: string;
  targetHandle: string;
}

/**
 * Execution lifecycle statuses for a workflow run.
 */
export type WorkflowRunStatus =
  | "pending"
  | "running"
  | "awaiting_review"
  | "awaiting_tool_approval"
  | "completed"
  | "failed";

/**
 * Per-node runtime status and trace state persisted in `workflow_run.node_states`.
 */
export interface WorkflowNodeRunState {
  status:
    | "pending"
    | "running"
    | "completed"
    | "skipped"
    | "awaiting_review"
    | "awaiting_tool_approval"
    | "failed";
  reviewPhase?: "before" | "after";
  summary?: string;
  branchTaken?: "true" | "false";
  conditionReasoning?: string;
  filterSummary?: { kept: number; total: number; reasoning?: string };
  loopSummary?: { iterations: number; totalItems: number; truncated: boolean };
  httpResponse?: { status: number; statusText: string; data: unknown };
  structuredOutput?: Record<string, unknown>;
  userInput?: Record<string, unknown>;
  artifact?: ArtifactData | null;
  uiSnapshots?: Record<string, string>;
  toolCalls?: ToolCallState[];
  toolResults?: Array<{
    toolCallId: string;
    toolName: string;
    result: unknown;
    serverName?: string;
  }>;
  pendingToolApprovals?: PendingApproval[];
  gateId?: string;
  outputAttachmentId?: string;
  errorMessage?: string;
  startedAt?: string;
  completedAt?: string;
}

/**
 * Client-normalized workflow definition with graph node/trigger metadata.
 */
export interface WorkflowItem {
  id: string;
  userId: string;
  name: string;
  description: string;
  globalContext?: string;
  modelId?: string;
  reasoningEffort?: ReasoningEffort | null;
  tools: string[];
  skillMode: SkillMode;
  skillIds: string[];
  knowledgeBaseIds: string[];
  subagentIds: string[];
  requiresFileUpload: boolean;
  canvasConfig: WorkflowCanvasConfig;
  approvalConfig: WorkflowApprovalConfig;
  webhookSecret?: string | null;
  nodeCount?: number;
  hasManualTrigger?: boolean;
  hasWebhookTrigger?: boolean;
  hasScheduleTrigger?: boolean;
  /** Present only when accessed via a share grant; absent for owned workflows. */
  access?: SharedAccess;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Complete workflow record hydrated with its persisted DAG nodes and edges.
 */
export interface WorkflowWithGraph extends WorkflowItem {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

/**
 * Client-normalized workflow run record.
 */
export interface WorkflowRunItem {
  id: string;
  workflowId: string;
  userId: string;
  triggerType: "manual" | "webhook" | "schedule";
  status: WorkflowRunStatus;
  currentNodeId: string | null;
  dryRun: boolean;
  initialData: Record<string, unknown>;
  nodeStates: Record<string, WorkflowNodeRunState>;
  contextData: Record<string, unknown>;
  inputAttachmentIds: string[];
  outputAttachmentIds: string[];
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}
