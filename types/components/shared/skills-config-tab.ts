import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type { Skill } from "@/types/skill/skill";

/**
 * Represents skills config tab props.
 *
 * @author Maruf Bepary
 */
export interface SkillsConfigTabProps {
  projectId?: string;
  agentId?: string;
  assistantId?: string;
  skillMode: SkillMode;
  onSkillModeChange: (mode: SkillMode) => void;
  selectedSkillIds: Set<string>;
  onToggleSkill: (id: string) => void;
  onSelectSkills?: (ids: Set<string>) => void;
  skills: Skill[];
  onSave?: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
  title?: string;
  description?: string;
  className?: string;
  disabled?: boolean;
}
