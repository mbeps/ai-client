import type { Agent } from "@/types/agent/agent";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Skill } from "@/types/skill/skill";
import type {
  WorkflowCanvasConfig,
  WorkflowEdge,
  WorkflowNode,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowNodeInspectorView}. */
export interface WorkflowNodeInspectorViewProps {
  canImportCurl: boolean;
  node: WorkflowNode;
  allNodes: WorkflowNode[];
  edges: WorkflowEdge[];
  workflowId: string;
  webhookSecret?: string | null;
  canvasConfig?: WorkflowCanvasConfig;
  requiresFileUpload?: boolean;
  onRequiresFileUploadChange?: (requires: boolean) => void;
  mcpServers: McpServer[];
  knowledgebases?: Knowledgebase[];
  skills?: Skill[];
  agents?: Agent[];
  onBack: () => void;
  onUpdateNode: (nodeId: string, updates: Partial<WorkflowNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onRegenerateWebhookSecret?: () => Promise<void> | void;
}
