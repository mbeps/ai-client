import type { ReactNode } from "react";
import type { Agent } from "@/types/agent/agent";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Skill } from "@/types/skill/skill";
import type {
  WorkflowCanvasConfig,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowRightPanel}. */
export interface WorkflowRightPanelProps {
  canImportCurl: boolean;
  workflowId: string;
  selectedNode: WorkflowNode | null;
  allNodes: WorkflowNode[];
  edges: WorkflowEdge[];
  webhookSecret?: string | null;
  canvasConfig?: WorkflowCanvasConfig;
  requiresFileUpload?: boolean;
  onRequiresFileUploadChange?: (requires: boolean) => void;
  mcpServers: McpServer[];
  knowledgebases?: Knowledgebase[];
  skills?: Skill[];
  agents?: Agent[];
  panelMode?: "build" | "chat";
  onPanelModeChange?: (mode: "build" | "chat") => void;
  chatSlot?: ReactNode;
  headerSlot?: ReactNode;
  open?: boolean;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  onAddNode: (type: WorkflowNodeType) => void;
  onAddAgentNode: (agent: Agent) => void;
  onDeselectNode: () => void;
  onUpdateNode: (nodeId: string, updates: Partial<WorkflowNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onRegenerateWebhookSecret?: () => Promise<void> | void;
}
