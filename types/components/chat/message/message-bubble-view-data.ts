import type { Citation } from "@/types/chat/citation";
import type { ParsedMessageMetadata } from "@/types/message/metadata";

/**
 * Represents message bubble view data.
 *
 * @author Maruf Bepary
 */
export interface MessageBubbleViewData {
  parsedMetadata: ParsedMessageMetadata;
  promptMeta: ParsedMessageMetadata["promptMeta"];
  selectedKbIds: string[];
  selectedSkillIds: string[];
  toolData: ParsedMessageMetadata["toolData"];
  promptIds: string[];
  modelName: string | null;
  assistantId?: string;
  citations: Citation[];
  displayContent: string;
}
