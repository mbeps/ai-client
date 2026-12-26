import type { AgentGuardrails } from "@/types/config/agent-guardrails";
import type { PromptMode } from "@/types/prompt/prompt";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";

/** Controlled form state managed by the agent editor hook. */
export type AgentFormState = {
  name: string;
  description: string;
  modelId: string | null;
  reasoningEffort: ReasoningEffort | null;
  prompt: string;
  subagentPrompt: string;
  selectedKbIds: string[];
  selectedTools: Set<string>;
  skillMode: SkillMode;
  selectedSkillIds: Set<string>;
  promptMode: PromptMode;
  selectedPromptIds: Set<string>;
  selectedSubagentIds: string[];
  guardrails: AgentGuardrails;
};
