import type { Agent } from "@/types/agent/agent";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Skill, SkillSummary } from "@/types/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";
import type { UiTemplateSummary } from "@/types/ui-template/ui-template";

/**
 * Optional layers composed into the system prompt on top of the three
 * project-scoped prompts.
 */
export interface SystemPromptOptions {
  attachmentNames?: string[];
  availableSkills?: SkillSummary[];
  selectedSkills?: Array<Skill | SkillRow>;
  supportsTools?: boolean;
  userContext?: { name?: string | null; email?: string | null };
  userMemories?: string[];
  projectMemories?: string[];
  isInProject?: boolean;
  canSaveMemory?: boolean;
  isSubagentDelegationEnabled?: boolean;
  availableSubagents?: readonly Agent[];
  canvasArtifacts?: ArtifactData[];
  compactionSummary?: string;
  isInteractiveUiEnabled?: boolean;
  availableUiTemplates?: UiTemplateSummary[];
}
