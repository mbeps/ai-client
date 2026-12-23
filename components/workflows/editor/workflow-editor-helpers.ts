import {
  type UploadWorkflowRunInputError,
  uploadWorkflowRunInput,
} from "@/actions/workflow-runs/upload-workflow-run-input";
import { MAX_SPREADSHEET_SIZE_BYTES } from "@/config/attachments";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { SkillMode } from "@/schemas/skill/skill-config";
import type { Agent } from "@/types/agent/agent";
import type { Result } from "@/types/result";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
  type WorkflowApprovalConfig,
  type WorkflowCanvasConfig,
  type WorkflowEdge,
  type WorkflowNode,
  type WorkflowNodeType,
  type WorkflowWithGraph,
} from "@/types/workflows/workflow";

/** Form setters used when hydrating a loaded workflow record. */
export interface WorkflowFormSetters {
  setName: (name: string) => void;
  setDescription: (desc: string) => void;
  setGlobalContext: (ctx: string) => void;
  setModelId: (id: string) => void;
  setReasoningEffort?: (effort: ReasoningEffort | null) => void;
  setTools: (tools: Set<string>) => void;
  setSkillMode: (mode: SkillMode) => void;
  setSkillIds: (ids: Set<string>) => void;
  setKnowledgeBaseIds: (ids: Set<string>) => void;
  setSubagentIds: (ids: string[]) => void;
  setRequiresFileUpload: (requires: boolean) => void;
  setCanvasConfig: (config: WorkflowCanvasConfig) => void;
  setApprovalConfig: (config: WorkflowApprovalConfig) => void;
  setWebhookSecret: (secret: string | null) => void;
  setNodes: (nodes: WorkflowNode[]) => void;
  setEdges: (edges: WorkflowEdge[]) => void;
}

/** State snapshot serialized for create/update workflow actions. */
export interface WorkflowPayloadInput {
  name: string;
  description: string;
  globalContext: string;
  modelId: string;
  reasoningEffort: ReasoningEffort | null;
  tools: Set<string>;
  skillMode: SkillMode;
  skillIds: Set<string>;
  knowledgeBaseIds: Set<string>;
  subagentIds: string[];
  requiresFileUpload: boolean;
  canvasConfig: WorkflowCanvasConfig;
  approvalConfig: WorkflowApprovalConfig;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

function buildUniqueVarName(prefix: string, nodes: WorkflowNode[]): string {
  const existing = new Set(nodes.map((n) => n.data.variableName));
  let idx = 1;
  while (existing.has(`${prefix}${idx}`)) {
    idx += 1;
  }
  return `${prefix}${idx}`;
}

function sanitizeVariablePrefix(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^[^a-z_]+/, "")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return cleaned || "agent";
}

/**
 * Instantiates an `ai_step` workflow node pre-bound to an existing Agent persona.
 */
export function createAgentWorkflowNode(
  agent: Pick<Agent, "id" | "name">,
  position: { x: number; y: number },
  existingNodes: WorkflowNode[],
): WorkflowNode {
  return {
    id: crypto.randomUUID(),
    type: "ai_step",
    name: agent.name,
    position,
    data: {
      kind: "ai_step",
      variableName: buildUniqueVarName(
        sanitizeVariablePrefix(agent.name),
        existingNodes,
      ),
      agentId: agent.id,
      prompt: "",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: false,
    },
  };
}

/**
 * Instantiates a new workflow DAG node with safe default payload values.
 */
export function createDefaultWorkflowNode(
  type: WorkflowNodeType,
  position: { x: number; y: number },
  existingNodes: WorkflowNode[],
): WorkflowNode {
  const id = crypto.randomUUID();
  switch (type) {
    case "manual_trigger":
      return {
        id,
        type,
        name: "Manual Trigger",
        position,
        data: {
          kind: "manual_trigger",
          variableName: buildUniqueVarName("trigger", existingNodes),
        },
      };
    case "webhook_trigger":
      return {
        id,
        type,
        name: "Webhook Trigger",
        position,
        data: {
          kind: "webhook_trigger",
          variableName: buildUniqueVarName("webhook", existingNodes),
          secretHeaderName: "x-webhook-secret",
        },
      };
    case "schedule_trigger":
      return {
        id,
        type,
        name: "Schedule Trigger",
        position,
        data: {
          kind: "schedule_trigger",
          variableName: buildUniqueVarName("schedule", existingNodes),
          cronExpression: "0 9 * * *",
          timezone: "UTC",
          enabled: true,
        },
      };
    case "ai_step":
      return {
        id,
        type,
        name: `AI Step ${existingNodes.length + 1}`,
        position,
        data: {
          kind: "ai_step",
          variableName: buildUniqueVarName("step", existingNodes),
          prompt: "",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      };
    case "if_condition":
      return {
        id,
        type,
        name: "If Condition",
        position,
        data: {
          kind: "if_condition",
          variableName: buildUniqueVarName("condition", existingNodes),
          evaluationMode: "deterministic",
          logic: "and",
          rules: [],
        },
      };
    case "loop":
      return {
        id,
        type,
        name: "Loop",
        position,
        data: {
          kind: "loop",
          variableName: buildUniqueVarName("loop", existingNodes),
          mode: "for_each",
          itemsTemplate: "",
          maxIterations: 20,
        },
      };
    case "filter":
      return {
        id,
        type,
        name: "Filter",
        position,
        data: {
          kind: "filter",
          variableName: buildUniqueVarName("filter", existingNodes),
          itemsTemplate: "",
          evaluationMode: "deterministic",
          logic: "and",
          rules: [],
          continueWhenEmpty: true,
        },
      };
    case "http_request":
      return {
        id,
        type,
        name: "HTTP Request",
        position,
        data: {
          kind: "http_request",
          variableName: buildUniqueVarName("http", existingNodes),
          method: "GET",
          url: "https://",
          headers: [],
          requiresReview: false,
        },
      };
    case "render_ui":
      return {
        id,
        type,
        name: "Render UI",
        position,
        data: {
          kind: "render_ui",
          variableName: buildUniqueVarName("ui", existingNodes),
          templateName: "",
          stateBindings: [],
          waitForInput: false,
        },
      };
  }
}

/**
 * Assigns non-overlapping left-to-right topological grid coordinates to DAG nodes.
 */
export function autoLayoutWorkflowNodes(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
): WorkflowNode[] {
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  const depthMap = new Map<string, number>();

  for (const node of nodes) {
    inDegree.set(node.id, 0);
    outgoing.set(node.id, []);
    depthMap.set(node.id, 0);
  }

  for (const edge of edges) {
    if (!inDegree.has(edge.sourceNodeId) || !inDegree.has(edge.targetNodeId)) {
      continue;
    }
    inDegree.set(edge.targetNodeId, inDegree.get(edge.targetNodeId)! + 1);
    outgoing.get(edge.sourceNodeId)?.push(edge.targetNodeId);
  }

  const queue = nodes.filter((n) => inDegree.get(n.id)! === 0).map((n) => n.id);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currDepth = depthMap.get(curr)!;
    for (const next of outgoing.get(curr)!) {
      depthMap.set(next, Math.max(depthMap.get(next)!, currDepth + 1));
      const remaining = inDegree.get(next)! - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  const layerCounters = new Map<number, number>();
  return nodes.map((node) => {
    const layer = depthMap.get(node.id)!;
    const row = layerCounters.get(layer) ?? 0;
    layerCounters.set(layer, row + 1);
    return {
      ...node,
      position: { x: 80 + layer * 340, y: 100 + row * 180 },
    };
  });
}

/**
 * Populates workflow editor form states from a loaded graph record.
 */
export function hydrateWorkflowFormState(
  workflow: WorkflowWithGraph,
  setters: WorkflowFormSetters,
): void {
  const requiresFileUpload = Boolean(workflow.requiresFileUpload);
  const nodes = workflow.nodes ?? [];

  setters.setName(workflow.name);
  setters.setDescription(workflow.description ?? "");
  setters.setGlobalContext(workflow.globalContext ?? "");
  setters.setModelId(workflow.modelId ?? "");
  setters.setReasoningEffort?.(workflow.reasoningEffort ?? null);
  setters.setTools(new Set(workflow.tools ?? []));
  setters.setSkillMode(workflow.skillMode ?? "dynamic");
  setters.setSkillIds(new Set(workflow.skillIds ?? []));
  setters.setKnowledgeBaseIds(new Set(workflow.knowledgeBaseIds ?? []));
  setters.setSubagentIds(workflow.subagentIds ?? []);
  setters.setRequiresFileUpload(requiresFileUpload);
  setters.setCanvasConfig(
    workflow.canvasConfig ?? DEFAULT_WORKFLOW_CANVAS_CONFIG,
  );
  setters.setApprovalConfig(
    workflow.approvalConfig ?? DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  );
  setters.setWebhookSecret(workflow.webhookSecret ?? null);
  setters.setNodes(nodes);
  setters.setEdges(workflow.edges ?? []);
}

/**
 * Serializes current workflow editor state for `createWorkflow` / `updateWorkflow`.
 */
export function buildWorkflowPayload(state: WorkflowPayloadInput) {
  return {
    name: state.name,
    description: state.description.trim() || null,
    globalContext: state.globalContext.trim() || null,
    modelId: state.modelId.trim() || null,
    reasoningEffort: state.modelId.trim() ? state.reasoningEffort : null,
    tools: Array.from(state.tools),
    skillMode: state.skillMode,
    skillIds: Array.from(state.skillIds),
    knowledgeBaseIds: Array.from(state.knowledgeBaseIds),
    subagentIds: state.subagentIds,
    requiresFileUpload: state.requiresFileUpload,
    canvasConfig: state.canvasConfig,
    approvalConfig: state.approvalConfig,
    nodes: state.nodes,
    edges: state.edges,
  };
}

/**
 * Uploads selected input files for a manual workflow run and returns attachment IDs.
 */
export async function uploadWorkflowRunFiles(
  files: File[],
): Promise<Result<string[], UploadWorkflowRunInputError>> {
  if (files.length === 0) return ok([]);
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_SPREADSHEET_SIZE_BYTES) {
    return fail({
      code: ERROR_CODE.FILE_TOO_LARGE,
      message: "Total input file size exceeds the 50 MB limit.",
    });
  }
  const formData = new FormData();
  for (const file of files) {
    formData.append("files", file);
  }
  const res = await uploadWorkflowRunInput(formData);
  if (!res.ok) {
    return fail(res.error);
  }
  return ok(res.value.map((item) => item.id));
}
