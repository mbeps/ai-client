import type { Agent } from "@/types/agent/agent";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type { SharedAccess } from "@/types/sharing/shared-access";
import type { Skill } from "@/types/skill/skill";
import type {
  WorkflowCanvasConfig,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowRunItem,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowEditorTabsList}. */
export interface WorkflowEditorTabsListProps {
  isNew: boolean;
  nodeCount: number;
  runCount: number;
  access?: SharedAccess;
}

/** Props for {@link WorkflowEditorTabs}. */
export interface WorkflowEditorTabsProps {
  activeTab: string;
  onActiveTabChange: (tab: string) => void;
  isNew: boolean;
  workflowId: string;
  access?: SharedAccess;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  onNodesChange: (nodes: WorkflowNode[]) => void;
  onEdgesChange: (edges: WorkflowEdge[]) => void;
  onAddNode: (
    type: WorkflowNodeType,
    position: { x: number; y: number },
    configuredNode?: WorkflowNode,
  ) => void;
  onUpdateNode: (nodeId: string, updates: Partial<WorkflowNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onAutoLayout: () => void;
  onRunWorkflow?: () => void;
  webhookSecret?: string | null;
  onRegenerateWebhookSecret?: () => Promise<void> | void;
  onBeforeBuilderChatSend?: () => Promise<boolean> | boolean;
  onCreateDraftForBuilderChat?: () => Promise<void> | void;
  onWorkflowMutated?: () => Promise<void> | void;
  panelMode?: "build" | "chat";
  onPanelModeChange?: (mode: "build" | "chat") => void;
  globalContext: string;
  onGlobalContextChange: (ctx: string) => void;
  knowledgebases: Knowledgebase[];
  knowledgeBaseIds: Set<string>;
  onSelectKnowledgebases: (ids: Set<string>) => void;
  mcpServers: McpServer[];
  tools: Set<string>;
  onToggleTool: (serverId: string, toolName: string) => void;
  onBulkSelectTools: (
    serverId: string,
    toolNames: string[],
    enabled: boolean,
  ) => void;
  canvasConfig: WorkflowCanvasConfig;
  onCanvasConfigChange: (config: WorkflowCanvasConfig) => void;
  skillMode: SkillMode;
  onSkillModeChange: (mode: SkillMode) => void;
  skillIds: Set<string>;
  onSelectSkills: (ids: Set<string>) => void;
  skills: Skill[];
  agents?: Agent[];
  subagentIds?: string[];
  onToggleSubagent?: (id: string) => void;
  onSave: () => void;
  isSaving: boolean;
  runs: WorkflowRunItem[];
  isLoadingRuns: boolean;
  name: string;
  onNameChange: (name: string) => void;
  description: string;
  onDescriptionChange: (desc: string) => void;
  modelId: string;
  onModelIdChange: (modelId: string) => void;
  reasoningEffort?: ReasoningEffort | null;
  onReasoningEffortChange?: (effort: ReasoningEffort | null) => void;
  requiresFileUpload: boolean;
  onRequiresFileUploadChange: (requires: boolean) => void;
  onDelete: () => Promise<void> | void;
  isDeleting: boolean;
}
