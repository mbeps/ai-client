import type { ToolSet } from "ai";
import type { Agent } from "@/types/agent/agent";
import type { Attachment } from "@/types/db/chat-schema";
import type { ResolvedProvider } from "@/types/provider/resolved-provider";
import type { SkillSummary } from "@/types/skill/skill";
import type { ToolPermissionMode } from "@/types/tool/approval";
import type {
  AiStepNodeData,
  WorkflowApprovalConfig,
  WorkflowCanvasConfig,
} from "@/types/workflows/workflow";

/** Parameters for `filterStepTools`. */
export interface FilterStepToolsParams {
  step: AiStepNodeData;
  workflowRow: {
    tools: string[] | null;
    requiresFileUpload: boolean;
    canvasConfig: WorkflowCanvasConfig;
    approvalConfig?: WorkflowApprovalConfig;
  };
  allServers: Array<{ id: string; name: string }>;
  runMcpTools: ToolSet;
  runToolSourceMap: Record<string, string>;
  runToolServerIdMap?: Record<string, string>;
  runToolRawNameMap?: Record<string, string>;
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  autoApprovedMcpToolsByServer?: Record<string, string[]>;
  blockedMcpToolsByServer?: Record<string, string[]>;
  userId: string;
  /** Workflow owner whose config (skills, KBs) is resolved. Defaults to `userId`. */
  configOwnerId?: string;
  skillCatalog: SkillSummary[];
  activeWorkbookFilePath: string | null;
  currentAttachmentRows: Attachment[];
  dryRun?: boolean;
  linkedSubagents?: Agent[];
  resolvedProvider?: ResolvedProvider;
}
