import type { ModelMessage, ToolSet } from "ai";
import type { Agent } from "@/types/agent/agent";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Attachment } from "@/types/db/chat-schema";
import type { WorkflowApprovalResume } from "@/types/lib/workflows/workflow-tool-approval";
import type { ResolvedProvider } from "@/types/provider/resolved-provider";
import type { SkillSummary } from "@/types/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";
import type {
  PendingApproval,
  ToolPermissionMode,
} from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";
import type { UiTemplateSummary } from "@/types/ui-template/ui-template";
import type {
  AiStepNodeData,
  WorkflowApprovalConfig,
  WorkflowCanvasConfig,
} from "@/types/workflows/workflow";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

/** Parameters for `executeAiStepNode`. */
export interface ExecuteAiStepNodeParams {
  runId: string;
  nodeId: string;
  nodeName: string;
  stepIndex: number;
  userId: string;
  /** Workflow owner whose config (skills, KBs, UI templates) is resolved. Defaults to `userId`. */
  configOwnerId?: string;
  data: AiStepNodeData;
  workflow: {
    globalContext: string | null;
    tools: string[];
    requiresFileUpload: boolean;
    canvasConfig: WorkflowCanvasConfig;
    approvalConfig: WorkflowApprovalConfig;
  };
  context: Record<string, unknown>;
  resolvedProvider: ResolvedProvider;
  allServers: Array<{ id: string; name: string }>;
  runMcpTools: ToolSet;
  runToolSourceMap: Record<string, string>;
  runToolServerIdMap?: Record<string, string>;
  runToolRawNameMap?: Record<string, string>;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  autoApprovedMcpToolsByServer?: Record<string, string[]>;
  blockedMcpToolsByServer?: Record<string, string[]>;
  kbContext: string;
  skillCatalog: SkillSummary[];
  preloadedSkills: SkillRow[];
  linkedSubagents: Agent[];
  currentAttachmentRows: Attachment[];
  currentOutputAttachmentIds: string[];
  activeWorkbookFilePath: string | null;
  activeArtifact?: ArtifactData | null;
  dryRun: boolean;
  abortSignal?: AbortSignal;
  emit: (data: WorkflowStreamEvent) => Promise<void> | void;
  approvalResume?: WorkflowApprovalResume;
  agentPersonaPrompt?: string;
  effectiveTools?: string[];
  fileContext?: string;
  availableUiTemplates?: UiTemplateSummary[];
}

/** Result returned by `executeAiStepNode`. */
export type ExecuteAiStepNodeResult =
  | {
      status: "completed";
      summary: string;
      structuredOutput?: Record<string, unknown>;
      artifact: ArtifactData | null;
      uiSnapshots?: Record<string, string>;
      outputAttachmentId?: string;
      currentOutputAttachmentIds: string[];
      currentAttachmentRows: Attachment[];
      activeWorkbookFilePath: string | null;
      toolCalls: ToolCallState[];
    }
  | {
      status: "awaiting_tool_approval";
      pendingApprovals: PendingApproval[];
      approvalMessages?: ModelMessage[];
      toolCalls: ToolCallState[];
    }
  | {
      status: "failed";
      errorMessage: string;
      errorCode?: string;
    };
