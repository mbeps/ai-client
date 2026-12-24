import type { Agent } from "@/types/agent/agent";
import type { Attachment } from "@/types/attachment/attachment";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { Prompt } from "@/types/prompt/prompt";
import type { Skill } from "@/types/skill/skill";

/**
 * Trigger character currently active for mention popovers: '/' (unified command & mention menu), or null.
 *
 * @author Maruf Bepary
 */
export type MentionTrigger = "/" | null;

/**
 * Optional category filter parsed from a `/<type>` prefix in the command query.
 *
 * @author Maruf Bepary
 */
export type MentionTypeFilter =
  | "skill"
  | "prompt"
  | "agent"
  | "knowledgebase"
  | "attachment"
  | "action";

/**
 * Prompt mention item, distinguishing between local database prompts and discovered MCP prompts.
 *
 * @author Maruf Bepary
 */
export type MentionPromptItem =
  | (Prompt & { isMcp: false; isSkill?: false })
  | (DiscoveredPrompt & {
      id: string;
      title: string;
      shortcut: string;
      sourceServer: string;
      isMcp: true;
      isSkill?: false;
    });

/**
 * Skill mention item flagged with isSkill discriminator.
 *
 * @author Maruf Bepary
 */
export type MentionSkillItem = Skill & {
  isSkill: true;
  isMcp: false;
};

/**
 * Agent persona mention item.
 *
 * @author Maruf Bepary
 */
export type MentionAssistantItem = Agent & {
  isMcp: false;
  isSkill?: false;
};

/**
 * Knowledge base mention item.
 *
 * @author Maruf Bepary
 */
export type MentionKnowledgebaseItem = Knowledgebase & {
  isMcp: false;
  isSkill?: false;
};

/**
 * Slash command action item (e.g. /compact).
 *
 * @author Maruf Bepary
 */
export interface MentionActionItem {
  id: string;
  name: string;
  title: string;
  description: string;
  isAction: true;
  isMcp: false;
  isSkill?: false;
}

/**
 * Attachment mention item for currently attached or past chat attachments.
 *
 * @author Maruf Bepary
 */
export type MentionAttachmentItem = Attachment & {
  isAttachment: true;
  isMcp: false;
  isSkill?: false;
  source?: "current" | "past";
};

/**
 * Discriminated union of all supported mention candidates in the chat composer.
 *
 * @author Maruf Bepary
 */
export type MentionItem =
  | MentionActionItem
  | MentionAttachmentItem
  | MentionPromptItem
  | MentionAssistantItem
  | MentionSkillItem
  | MentionKnowledgebaseItem;
