"use client";

import {
  BrainCircuit,
  Database,
  FileText,
  History,
  LayoutPanelLeft,
  Network,
  Settings,
  Shield,
  Workflow,
  Wrench,
} from "lucide-react";
import { SidebarTabsList } from "@/components/shared/sidebar-tabs";
import { Badge } from "@/components/ui/badge";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { SkillMode } from "@/schemas/skill/skill-config";
import type { Agent } from "@/types/agent/agent";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Skill } from "@/types/skill/skill";
import type {
  WorkflowCanvasConfig,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowRunItem,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowEditorTabs}. */
export interface WorkflowEditorTabsProps {
  activeTab: string;
  onActiveTabChange: (tab: string) => void;
  isNew: boolean;
  workflowId: string;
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

/** Props for {@link WorkflowEditorTabsList}. */
export interface WorkflowEditorTabsListProps {
  isNew: boolean;
  nodeCount: number;
  runCount: number;
}

/**
 * Vertical sidebar tab trigger rail for the ten-tab DAG workflow studio.
 */
export function WorkflowEditorTabsList({
  isNew,
  nodeCount,
  runCount,
}: WorkflowEditorTabsListProps) {
  return (
    <SidebarTabsList
      className="max-h-full overflow-y-auto max-lg:justify-start"
      items={[
        {
          value: "canvas",
          label: "Workflow Canvas",
          icon: <Workflow className="mr-2 h-4 w-4" />,
          adornment:
            nodeCount > 0 ? (
              <Badge
                variant="secondary"
                className="ml-auto px-1.5 py-0 font-mono text-[10px]"
              >
                {nodeCount}
              </Badge>
            ) : null,
        },
        {
          value: "context",
          label: "Global Context",
          icon: <FileText className="mr-2 h-4 w-4" />,
        },
        {
          value: "knowledge",
          label: "Knowledge Bases",
          icon: <Database className="mr-2 h-4 w-4" />,
        },
        {
          value: "tools",
          label: "Tools",
          icon: <Wrench className="mr-2 h-4 w-4" />,
        },
        {
          value: "canvas-config",
          label: "Canvas",
          icon: <LayoutPanelLeft className="mr-2 h-4 w-4" />,
        },
        {
          value: "skills",
          label: "Skills",
          icon: <BrainCircuit className="mr-2 h-4 w-4" />,
        },
        {
          value: "subagents",
          label: "Subagents",
          icon: <Network className="mr-2 h-4 w-4" />,
        },
        ...(!isNew
          ? [
              {
                value: "runs",
                label: "Runs",
                icon: <History className="mr-2 h-4 w-4" />,
                adornment:
                  runCount > 0 ? (
                    <Badge
                      variant="secondary"
                      className="ml-auto px-1.5 py-0 font-mono text-[10px]"
                    >
                      {runCount}
                    </Badge>
                  ) : null,
              },
            ]
          : []),
        {
          value: "settings",
          label: "Settings",
          icon: <Settings className="mr-2 h-4 w-4" />,
        },
        ...(!isNew
          ? [
              {
                value: "danger",
                label: "Danger Zone",
                icon: <Shield className="mr-2 h-4 w-4" />,
              },
            ]
          : []),
      ]}
    />
  );
}
