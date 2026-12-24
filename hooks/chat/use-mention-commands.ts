"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  filterAccessiblePrompts,
  type PromptScopeContext,
} from "@/components/chat/prompt-picker/prompt-picker-utils";
import { BUILT_IN_KB_READER_ID } from "@/config/built-in-agents";
import {
  isActionItem,
  isAssistantItem,
  isAttachmentItem,
  isKnowledgebaseItem,
  isPromptItem,
  isSkillItem,
} from "@/hooks/chat/mention-item-guards";
import { normalizeSlashToken } from "@/lib/chat/inline-mentions";
import {
  filterAccessibleSkills,
  type SkillScopeContext,
} from "@/lib/skills/filter-accessible-skills";
import { useAppStore } from "@/lib/store/use-app-store";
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

const TYPE_FILTER_ALIASES: Record<string, MentionTypeFilter> = {
  skill: "skill",
  skills: "skill",
  prompt: "prompt",
  prompts: "prompt",
  agent: "agent",
  agents: "agent",
  assistant: "agent",
  assistants: "agent",
  knowledgebase: "knowledgebase",
  knowledgebases: "knowledgebase",
  kb: "knowledgebase",
  attachment: "attachment",
  attachments: "attachment",
  file: "attachment",
  files: "attachment",
  action: "action",
  actions: "action",
};

/**
 * Splits a slash command query into an optional type filter (e.g. `skill`, `prompt`,
 * `agent`, `knowledgebase`) and the remaining search query.
 *
 * @param query - Raw query text after `/`
 * @returns Parsed type filter and normalized search string
 */
function parseMentionQuery(query: string): {
  typeFilter: MentionTypeFilter | null;
  searchQuery: string;
} {
  const trimmed = query.trimStart().toLowerCase();
  const match = trimmed.match(/^(\S+)(?:\s+(.*))?$/);
  if (!match) {
    return { typeFilter: null, searchQuery: trimmed };
  }
  const [, firstToken, rest = ""] = match;
  const typeFilter = Object.hasOwn(TYPE_FILTER_ALIASES, firstToken)
    ? TYPE_FILTER_ALIASES[firstToken]
    : null;
  if (typeFilter) {
    return { typeFilter, searchQuery: rest.trim() };
  }
  return { typeFilter: null, searchQuery: trimmed };
}

function formatMentionInsertText(item: MentionItem): string | null {
  if (isActionItem(item)) return null;
  if (isSkillItem(item)) return normalizeSlashToken(item.name);
  if (isPromptItem(item)) {
    return item.isMcp
      ? normalizeSlashToken(item.name)
      : normalizeSlashToken(item.shortcut || item.title);
  }
  if (isAssistantItem(item) && item.name) {
    return normalizeSlashToken(item.name);
  }
  if (isKnowledgebaseItem(item) && item.name) {
    return normalizeSlashToken(item.name);
  }
  if (isAttachmentItem(item) && item.name) {
    return normalizeSlashToken(item.name);
  }
  return null;
}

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

/**
 * Manages unified slash-command (`/`) UI state and filtering for chat input.
 * Supports skills, prompts, assistants, and knowledgebases under `/`, with optional
 * type-prefix filtering (e.g. `/skill`, `/prompt`, `/agent`, `/knowledgebase`).
 * Filters items by query, handles keyboard navigation (arrow keys, enter, escape).
 *
 * @param input - Current textarea string content
 * @param setInput - Callback to update textarea content
 * @param textareaRef - React ref to underlying textarea DOM element
 * @param activeChatAssistantId - ID of assistant already assigned to current chat
 * @param initialSelectedPromptId - Pre-selected prompt ID or list of IDs
 * @param initialSelectedAssistantId - Pre-selected assistant ID
 * @param canMentionAssistant - Flag whether assistant tagging is permitted
 * @param selectedServerIds - Set of active MCP server IDs for filtering MCP prompts
 * @param onSelectSkill - Callback fired when a skill item is selected
 * @param onSelectKnowledgebase - Callback fired when a knowledge base is selected
 * @param knowledgebases - List of available knowledge bases
 * @returns Mention popover state, filtered items, selection handlers, and key handlers
 * @author Maruf Bepary
 */
function mapMcpPromptToMentionItem(mcp: DiscoveredPrompt): MentionPromptItem {
  return {
    ...mcp,
    id: `mcp:${mcp.serverId}:${mcp.name}`,
    title: mcp.name,
    shortcut: mcp.name,
    sourceServer: mcp.serverName,
    isMcp: true,
    isSkill: false,
  };
}

function filterSkillMentions(
  skills: Skill[],
  skillScopeContext: SkillScopeContext | undefined,
  q: string,
): MentionSkillItem[] {
  return filterAccessibleSkills(skills, skillScopeContext ?? {})
    .filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.displayName.toLowerCase().includes(q) ||
        s.description?.toLowerCase().includes(q),
    )
    .map((s): MentionSkillItem => ({ ...s, isSkill: true, isMcp: false }));
}

function filterPromptMentions(
  prompts: Prompt[],
  mcpPrompts: DiscoveredPrompt[],
  promptScopeContext: PromptScopeContext | undefined,
  selectedServerIds: Set<string> | undefined,
  q: string,
): MentionPromptItem[] {
  const local = filterAccessiblePrompts(prompts, promptScopeContext ?? {})
    .filter(
      (p) =>
        p.shortcut.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q),
    )
    .map((p): MentionPromptItem => ({ ...p, isMcp: false, isSkill: false }));

  const mcp = mcpPrompts
    .filter((p) => {
      if (selectedServerIds && !selectedServerIds.has(p.serverId)) {
        return false;
      }
      return (
        p.name.toLowerCase().includes(q) ||
        p.serverName.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q)
      );
    })
    .map(mapMcpPromptToMentionItem);

  return [...local, ...mcp];
}

function filterAgentMentions(
  agents: Agent[],
  q: string,
): MentionAssistantItem[] {
  return agents
    .filter(
      (a) =>
        a.id !== BUILT_IN_KB_READER_ID &&
        (a.name.toLowerCase().includes(q) ||
          a.description?.toLowerCase().includes(q)),
    )
    .map(
      (a): MentionAssistantItem => ({
        ...a,
        isMcp: false,
        isSkill: false,
      }),
    );
}

function filterKbMentions(
  kbs: Knowledgebase[],
  q: string,
): MentionKnowledgebaseItem[] {
  return kbs
    .filter(
      (kb) =>
        kb.name.toLowerCase().includes(q) ||
        kb.description?.toLowerCase().includes(q),
    )
    .map(
      (kb): MentionKnowledgebaseItem => ({
        ...kb,
        isMcp: false,
        isSkill: false,
      }),
    );
}

function filterActionMentions(
  actions: MentionActionItem[] | undefined,
  q: string,
): MentionActionItem[] {
  return (actions ?? []).filter(
    (act) =>
      act.name.toLowerCase().includes(q) ||
      act.title.toLowerCase().includes(q) ||
      act.description.toLowerCase().includes(q),
  );
}

function filterAttachmentMentions(
  attachments: MentionAttachmentItem[] | undefined,
  q: string,
): MentionAttachmentItem[] {
  return (attachments ?? []).filter((att) =>
    att.name.toLowerCase().includes(q),
  );
}

export function useMentionCommands(
  input: string,
  setInput: (value: string) => void,
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  activeChatAssistantId?: string | null,
  initialSelectedPromptId?: string | string[],
  initialSelectedAssistantId?: string,
  canMentionAssistant: boolean = true,
  selectedServerIds?: Set<string>,
  onSelectSkill?: (skill: Skill) => void,
  onSelectKnowledgebase?: (kb: Knowledgebase) => void,
  knowledgebases?: Knowledgebase[],
  promptScopeContext?: PromptScopeContext,
  skillScopeContext?: SkillScopeContext,
  actions?: MentionActionItem[],
  onSelectAction?: (action: MentionActionItem) => void,
  attachments?: MentionAttachmentItem[],
) {
  const prompts = useAppStore((state) => state.prompts);
  const agents = useAppStore((state) => state.agents);
  const skills = useAppStore((state) => state.skills);
  const mcpPrompts = useAppStore((state) => state.mcpPrompts);
  const kbs = knowledgebases ?? [];

  const [openTrigger, setOpenTrigger] = useState<MentionTrigger>(null);
  const [commandQuery, setCommandQuery] = useState("");
  const [cursorPosition, setCursorPosition] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const resolvePromptItemsByIds = useCallback(
    (ids: string[]): MentionPromptItem[] => {
      const items: MentionPromptItem[] = [];
      for (const id of ids) {
        const local = prompts.find((p) => p.id === id);
        if (local) {
          items.push({ ...local, isMcp: false, isSkill: false });
          continue;
        }

        const mcp = mcpPrompts.find(
          (p) => `mcp:${p.serverId}:${p.name}` === id,
        );
        if (mcp) {
          items.push(mapMcpPromptToMentionItem(mcp));
        }
      }
      return items;
    },
    [prompts, mcpPrompts],
  );

  const [selectedPrompts, setSelectedPrompts] = useState<MentionPromptItem[]>(
    () => {
      if (!initialSelectedPromptId) return [];
      const ids = Array.isArray(initialSelectedPromptId)
        ? initialSelectedPromptId
        : [initialSelectedPromptId];
      return resolvePromptItemsByIds(ids);
    },
  );

  const hasHydratedInitialPromptsRef = useRef(selectedPrompts.length > 0);
  useEffect(() => {
    if (hasHydratedInitialPromptsRef.current || !initialSelectedPromptId)
      return;
    const ids = Array.isArray(initialSelectedPromptId)
      ? initialSelectedPromptId
      : [initialSelectedPromptId];
    if (ids.length === 0) return;
    const resolved = resolvePromptItemsByIds(ids);
    if (resolved.length > 0) {
      hasHydratedInitialPromptsRef.current = true;
      setSelectedPrompts(resolved);
    }
  }, [initialSelectedPromptId, resolvePromptItemsByIds]);

  const [selectedAssistant, setSelectedAssistant] = useState<Agent | null>(
    initialSelectedAssistantId
      ? agents.find((a) => a.id === initialSelectedAssistantId) || null
      : null,
  );

  const hasHydratedInitialAssistantRef = useRef(selectedAssistant !== null);
  useEffect(() => {
    if (hasHydratedInitialAssistantRef.current || !initialSelectedAssistantId) {
      return;
    }
    const resolved = agents.find((a) => a.id === initialSelectedAssistantId);
    if (resolved) {
      hasHydratedInitialAssistantRef.current = true;
      setSelectedAssistant(resolved);
    }
  }, [initialSelectedAssistantId, agents]);

  const parsedQuery = useMemo(
    () => parseMentionQuery(commandQuery),
    [commandQuery],
  );
  const typeFilter = openTrigger === "/" ? parsedQuery.typeFilter : null;

  const filteredItems = useMemo(() => {
    if (openTrigger !== "/") return [];
    const { typeFilter: activeTypeFilter, searchQuery: q } = parsedQuery;
    const results: MentionItem[] = [];

    if (!activeTypeFilter || activeTypeFilter === "skill") {
      results.push(...filterSkillMentions(skills, skillScopeContext, q));
    }

    if (!activeTypeFilter || activeTypeFilter === "prompt") {
      results.push(
        ...filterPromptMentions(
          prompts,
          mcpPrompts,
          promptScopeContext,
          selectedServerIds,
          q,
        ),
      );
    }

    const canSelectAssistant =
      !selectedAssistant && !activeChatAssistantId && canMentionAssistant;

    if (
      canSelectAssistant &&
      (!activeTypeFilter || activeTypeFilter === "agent")
    ) {
      results.push(...filterAgentMentions(agents, q));
    }

    if (!activeTypeFilter || activeTypeFilter === "knowledgebase") {
      results.push(...filterKbMentions(kbs, q));
    }

    if (!activeTypeFilter || activeTypeFilter === "attachment") {
      results.push(...filterAttachmentMentions(attachments, q));
    }

    if (!activeTypeFilter || activeTypeFilter === "action") {
      results.push(...filterActionMentions(actions, q));
    }

    return results;
  }, [
    parsedQuery,
    skills,
    prompts,
    mcpPrompts,
    agents,
    kbs,
    attachments,
    actions,
    openTrigger,
    selectedServerIds,
    promptScopeContext,
    skillScopeContext,
    selectedAssistant,
    activeChatAssistantId,
    canMentionAssistant,
  ]);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const value = e.target.value;
      const pos = e.target.selectionStart ?? 0;
      setInput(value);
      setCursorPosition(pos);

      const textBeforeCursor = value.slice(0, pos);
      const triggerIndex = textBeforeCursor.lastIndexOf("/");

      if (triggerIndex !== -1) {
        const isStartOfLine = triggerIndex === 0;
        const isAfterSpace =
          textBeforeCursor[triggerIndex - 1] === " " ||
          textBeforeCursor[triggerIndex - 1] === "\n";
        const hasNewlineAfterTrigger = value
          .slice(triggerIndex, pos)
          .includes("\n");
        const query = value.slice(triggerIndex + 1, pos);
        const queryHasWhitespace = /\s/.test(query);
        const firstToken = query.trimStart().split(/\s+/)[0]?.toLowerCase();
        const isTypeFilterQuery =
          firstToken !== undefined &&
          Object.hasOwn(TYPE_FILTER_ALIASES, firstToken);

        if (
          (isStartOfLine || isAfterSpace) &&
          !hasNewlineAfterTrigger &&
          (!queryHasWhitespace || isTypeFilterQuery)
        ) {
          setOpenTrigger("/");
          setCommandQuery(query);
          setSelectedIndex(0);
        } else {
          setOpenTrigger(null);
        }
      } else {
        setOpenTrigger(null);
      }
    },
    [setInput],
  );

  const handleSelect = useCallback(
    (item: MentionItem) => {
      if (!openTrigger) return;

      const textBeforeCursor = input.slice(0, cursorPosition);
      const triggerIndex = textBeforeCursor.lastIndexOf(openTrigger);

      if (triggerIndex !== -1) {
        const mentionText = formatMentionInsertText(item);
        const insertion = mentionText ? `${mentionText} ` : "";
        const nextCursor = triggerIndex + insertion.length;
        const newInput =
          input.slice(0, triggerIndex) +
          insertion +
          input.slice(cursorPosition);

        setInput(newInput);

        if (openTrigger === "/") {
          if (isActionItem(item)) {
            onSelectAction?.(item);
          } else if (isSkillItem(item)) {
            onSelectSkill?.(item);
          } else if (isPromptItem(item)) {
            setSelectedPrompts((prev) => {
              if (prev.some((p) => p.id === item.id)) return prev;
              return [...prev, item];
            });
          } else if (isAssistantItem(item)) {
            setSelectedAssistant(item);
          } else if (isKnowledgebaseItem(item)) {
            onSelectKnowledgebase?.(item);
          }
        }

        setOpenTrigger(null);

        setTimeout(() => {
          if (textareaRef.current) {
            textareaRef.current.focus();
            textareaRef.current.setSelectionRange(nextCursor, nextCursor);
          }
        }, 0);
      }
    },
    [
      input,
      cursorPosition,
      setInput,
      textareaRef,
      openTrigger,
      onSelectSkill,
      onSelectKnowledgebase,
      onSelectAction,
    ],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!openTrigger) return false;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (filteredItems.length > 0) {
          setSelectedIndex((prev) => (prev + 1) % filteredItems.length);
        }
        return true;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (filteredItems.length > 0) {
          setSelectedIndex(
            (prev) => (prev - 1 + filteredItems.length) % filteredItems.length,
          );
        }
        return true;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (filteredItems[selectedIndex]) {
          handleSelect(filteredItems[selectedIndex]);
        }
        return true;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setOpenTrigger(null);
        return true;
      }
      return false;
    },
    [openTrigger, filteredItems, selectedIndex, handleSelect],
  );

  return {
    openTrigger,
    setOpenTrigger,
    commandQuery,
    typeFilter,
    filteredItems,
    selectedIndex,
    setSelectedIndex,
    selectedPrompts,
    setSelectedPrompts,
    selectedAssistant,
    setSelectedAssistant,
    handleInputChange,
    handleKeyDown,
    handleSelect,
  };
}
