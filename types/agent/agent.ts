import type { AgentGuardrails } from "@/types/config/agent-guardrails";
import type { PromptMode } from "@/types/prompt/prompt";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type { SharedAccess } from "@/types/sharing/shared-access";

/**
 * Unified AI Agent domain entity.
 * Represents both custom user-created Agents and read-only Built-in System Agents.
 */
export interface Agent {
  id: string;
  userId: string;
  name: string;
  description: string;
  prompt: string;
  subagentPrompt: string;
  modelId: string | null;
  reasoningEffort?: ReasoningEffort | null;
  knowledgebaseIds: string[];
  tools: string[];
  skillMode: SkillMode;
  skillIds: string[];
  promptMode: PromptMode;
  promptIds: string[];
  subagentIds: string[];
  guardrails: AgentGuardrails;
  isBuiltIn?: boolean;
  isOrchestrator?: boolean;
  usedByCount?: number;
  access?: SharedAccess;
  createdAt: Date;
  updatedAt: Date;
}
