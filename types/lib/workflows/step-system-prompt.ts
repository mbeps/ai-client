import type { ToolSet } from "ai";
import type { Agent } from "@/types/agent/agent";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { SkillSummary } from "@/types/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";
import type { UiTemplateSummary } from "@/types/ui-template/ui-template";
import type {
  AiStepNodeData,
  WorkflowApprovalConfig,
  WorkflowCanvasConfig,
} from "@/types/workflows/workflow";

/** Parameters for `buildStepSystemPrompt`. */
export interface BuildStepSystemPromptParams {
  compiledPrompt: string;
  nodeData: AiStepNodeData;
  workflowRow: {
    globalContext: string | null;
    canvasConfig: WorkflowCanvasConfig;
    approvalConfig?: WorkflowApprovalConfig;
    tools?: string[];
  };
  filteredTools: ToolSet;
  skillCatalog: SkillSummary[];
  preloadedSkills: SkillRow[];
  kbContext: string;
  fileContext: string;
  dryRun?: boolean;
  linkedSubagents?: Agent[];
  activeArtifact?: ArtifactData | null;
  agentPersonaPrompt?: string;
  availableUiTemplates?: UiTemplateSummary[];
}
