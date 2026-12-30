import type { Agent } from "@/types/agent/agent";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Skill } from "@/types/skill/skill";
import type {
  WorkflowCanvasConfig,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeRunState,
  WorkflowNodeType,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowCanvas}. */
export interface WorkflowCanvasProps {
  canImportCurl?: boolean;
  workflowId: string;
  webhookSecret?: string | null;
  canvasConfig?: WorkflowCanvasConfig;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  onNodesChange?: (nodes: WorkflowNode[]) => void;
  onEdgesChange?: (edges: WorkflowEdge[]) => void;
  onAddNode?: (
    type: WorkflowNodeType,
    position: { x: number; y: number },
    configuredNode?: WorkflowNode,
  ) => void;
  onUpdateNode?: (nodeId: string, updates: Partial<WorkflowNode>) => void;
  onDeleteNode?: (nodeId: string) => void;
  onAutoLayout?: () => void;
  onRunWorkflow?: () => void;
  onRegenerateWebhookSecret?: () => Promise<void> | void;
  requiresFileUpload?: boolean;
  onRequiresFileUploadChange?: (requires: boolean) => void;
  nodeStates?: Record<string, WorkflowNodeRunState>;
  mcpServers?: McpServer[];
  knowledgebases?: Knowledgebase[];
  skills?: Skill[];
  agents?: Agent[];
  selectedNodeId?: string | null;
  onSelectNode?: (nodeId: string | null) => void;
  readOnly?: boolean;
  isNew?: boolean;
  onBeforeBuilderChatSend?: () => Promise<boolean> | boolean;
  onCreateDraftForBuilderChat?: () => Promise<void> | void;
  onWorkflowMutated?: () => Promise<void> | void;
  panelMode?: "build" | "chat";
  onPanelModeChange?: (mode: "build" | "chat") => void;
}
