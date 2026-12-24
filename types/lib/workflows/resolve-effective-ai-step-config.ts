import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";

/**
 * Resolved execution configuration for an `ai_step` node after applying
 * `Node override -> Linked Agent -> Workflow default` precedence.
 */
export interface EffectiveAiStepConfig {
  modelId: string | null;
  reasoningEffort: ReasoningEffort | undefined;
  knowledgeBaseIds: string[];
  skillMode: SkillMode;
  skillIds: string[];
  subagentIds: string[];
  toolIds: string[];
  mcpServerIds: string[];
  agentPersonaPrompt?: string;
}
