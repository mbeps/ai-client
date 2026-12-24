import type { AgentGuardrails } from "@/types/config/agent-guardrails";

/**
 * Props for the AgentGuardrailsTab component.
 */
export interface AgentGuardrailsTabProps {
  guardrails: AgentGuardrails;
  onGuardrailsChange: (next: AgentGuardrails) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
  disabled?: boolean;
}
