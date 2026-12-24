import type { SkillBundledFile } from "@/types/skill/skill";

/**
 * Represents parsed skill.
 *
 * @author Maruf Bepary
 */
export interface ParsedSkill {
  name: string;
  displayName: string;
  description: string;
  content: string;
  files: SkillBundledFile[];
}
