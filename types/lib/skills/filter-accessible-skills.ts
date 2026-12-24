import type { SkillMode } from "@/types/schemas/skill/skill-config";

/**
 * Context determining which skills are accessible in the active chat or view.
 *
 * @author Maruf Bepary
 */
export interface SkillScopeContext {
  projectId?: string | null;
  agentId?: string | null;
  skillMode?: SkillMode;
  skillIds?: string[];
}
