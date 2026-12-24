import type { KnowledgebaseWithCount } from "@/types/actions/knowledgebases/list-knowledgebases";

/**
 * Props for the AgentKnowledgebasesTab component.
 */
export interface AgentKnowledgebasesTabProps {
  selectedKbIds: string[];
  onToggleKb?: (kbId: string) => void;
  onSelectKbIds?: (ids: string[]) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
  disabled?: boolean;
  knowledgebases?: KnowledgebaseWithCount[];
}
