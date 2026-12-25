import type { RagMode } from "@/types/config/env";
import type { UserModelOption } from "@/types/hooks/use-user-models";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";

/**
 * Represents kb settings tab props.
 *
 * @author Maruf Bepary
 */
export interface KbSettingsTabProps {
  name: string;
  onNameChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  metadataModelId?: string | null;
  onMetadataModelChange?: (value: string | null) => void;
  chatModels?: UserModelOption[];
  globalKbModelLabel?: string;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  embeddingModelLabel: string;
  kb: KnowledgebaseRow;
  onReindex?: () => Promise<void> | void;
  ragMode?: RagMode;
}
