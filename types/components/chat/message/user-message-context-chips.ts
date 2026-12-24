import type { KnowledgebaseWithCount } from "@/types/actions/knowledgebases/list-knowledgebases";

/**
 * Represents user message context chips props.
 *
 * @author Maruf Bepary
 */
export interface UserMessageContextChipsProps {
  promptIds: string[];
  prompts: Array<{ id: string; title?: string; shortcut?: string }>;
  selectedSkillIds: string[];
  skills: Array<{ id: string; name: string; displayName?: string }>;
  selectedKbIds: string[];
  knowledgebases: KnowledgebaseWithCount[];
}
