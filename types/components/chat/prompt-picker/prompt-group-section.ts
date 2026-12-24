import type { PromptGroup } from "@/types/components/chat/prompt-picker/prompt-picker-utils";
import type { MentionPromptItem } from "@/types/hooks/chat/use-mention-commands";

/**
 * Props for the collapsible prompt group section.
 *
 * @author Maruf Bepary
 */
export interface PromptGroupSectionProps {
  /** Group metadata and child prompt items. */
  group: PromptGroup;
  /** Whether this group accordion is currently open. */
  isExpanded: boolean;
  /** Set of active selected prompt IDs. */
  selectedPromptIds?: Set<string>;
  /** Callback to toggle accordion expansion. */
  onToggleExpand: (groupId: string) => void;
  /** Callback to toggle an individual prompt item. */
  onTogglePrompt?: (prompt: MentionPromptItem) => void;
  /** Optional bulk toggle callback for the whole group. */
  onBulkToggleGroup?: (group: PromptGroup, select: boolean) => void;
}
