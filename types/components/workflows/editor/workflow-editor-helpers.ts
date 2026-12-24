import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type {
  WorkflowApprovalConfig,
  WorkflowCanvasConfig,
  WorkflowEdge,
  WorkflowNode,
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
