import type {
  MentionActionItem,
  MentionAssistantItem,
  MentionAttachmentItem,
  MentionItem,
  MentionKnowledgebaseItem,
  MentionPromptItem,
  MentionSkillItem,
} from "@/types/hooks/chat/use-mention-commands";

/**
 * Type guard for MentionAttachmentItem.
 *
 * @param item - Candidate mention item to test
 * @returns True if item conforms to MentionAttachmentItem
 * @author Maruf Bepary
 */
export function isAttachmentItem(
  item: MentionItem,
): item is MentionAttachmentItem {
  return (
    "isAttachment" in item &&
    (item as { isAttachment?: boolean }).isAttachment === true
  );
}

/**
 * Type guard for MentionActionItem.
 *
 * @param item - Candidate mention item to test
 * @returns True if item conforms to MentionActionItem
 * @author Maruf Bepary
 */
export function isActionItem(item: MentionItem): item is MentionActionItem {
  return (
    "isAction" in item && (item as { isAction?: boolean }).isAction === true
  );
}

/**
 * Type guard for MentionPromptItem.
 *
 * @param item - Candidate mention item to test
 * @returns True if item conforms to MentionPromptItem
 * @author Maruf Bepary
 */
export function isPromptItem(item: MentionItem): item is MentionPromptItem {
  return (
    "shortcut" in item &&
    !("isSkill" in item && (item as { isSkill?: boolean }).isSkill)
  );
}

/**
 * Type guard for MentionSkillItem.
 *
 * @param item - Candidate mention item to test
 * @returns True if item conforms to MentionSkillItem
 * @author Maruf Bepary
 */
export function isSkillItem(item: MentionItem): item is MentionSkillItem {
  return "isSkill" in item && (item as { isSkill?: boolean }).isSkill === true;
}

/**
 * Type guard for MentionAssistantItem.
 *
 * @param item - Candidate mention item to test
 * @returns True if item conforms to MentionAssistantItem
 * @author Maruf Bepary
 */
export function isAssistantItem(
  item: MentionItem,
): item is MentionAssistantItem {
  return (
    !("shortcut" in item) &&
    !("documentCount" in item) &&
    !(item as { isSkill?: boolean }).isSkill &&
    !(item as { isAction?: boolean }).isAction &&
    !(item as { isAttachment?: boolean }).isAttachment
  );
}

/**
 * Type guard for MentionKnowledgebaseItem.
 *
 * @param item - Candidate mention item to test
 * @returns True if item conforms to MentionKnowledgebaseItem
 * @author Maruf Bepary
 */
export function isKnowledgebaseItem(
  item: MentionItem,
): item is MentionKnowledgebaseItem {
  return "documentCount" in item && "indexStatus" in item;
}
