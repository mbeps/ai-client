import type { SkillSummary } from "@/types/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";

/** Skill configuration resolved for a single chat or automation run. */
export interface ResolvedContextSkills {
  /** Catalog injected into the system prompt for progressive disclosure via `load_skill`. */
  availableSkills: SkillSummary[];
  /** Skills whose full instructions are pre-injected into the system prompt. */
  selectedSkills: SkillRow[];
}
