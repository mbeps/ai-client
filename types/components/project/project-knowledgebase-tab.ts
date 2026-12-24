import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";

/**
 * Represents project knowledgebase tab props.
 *
 * @author Maruf Bepary
 */
export interface ProjectKnowledgebaseTabProps {
  knowledgebases: Knowledgebase[];
  selectedKbId: string | null;
  onSelectKbId: (id: string | null) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
}
