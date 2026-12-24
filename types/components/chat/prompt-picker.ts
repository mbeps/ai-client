import type React from "react";
import type { MentionPromptItem } from "@/types/hooks/chat/use-mention-commands";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { Prompt } from "@/types/prompt/prompt";

/**
 * Represents prompt picker props.
 *
 * @author Maruf Bepary
 */
export interface PromptPickerProps {
  prompts?: Prompt[];
  mcpPrompts?: DiscoveredPrompt[];
  selectedPromptIds?: Set<string>;
  onTogglePrompt?: (prompt: MentionPromptItem) => void;
  onSelectAll?: (prompts: MentionPromptItem[]) => void;
  onClearAll?: () => void;
  className?: string;
  maxHeight?: string;
  defaultExpanded?: boolean;
}

/**
 * Represents prompt picker dialog props.
 *
 * @author Maruf Bepary
 */
export interface PromptPickerDialogProps {
  prompts?: Prompt[];
  mcpPrompts?: DiscoveredPrompt[];
  selectedPromptIds?: Set<string>;
  onTogglePrompt?: (prompt: MentionPromptItem) => void;
  onClearAll?: () => void;
  trigger?: React.ReactNode;
}
