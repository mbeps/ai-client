import { useCallback, useEffect, useRef, useState } from "react";
import { LINKABLE_BUILT_IN_AGENT_IDS } from "@/config/built-in-agents";
import { DEFAULT_ENABLED_TOOLS } from "@/config/tools";
import { extractServerIdsFromTools } from "@/lib/chat/extract-server-ids-from-tools";
import { useChatToolsStore } from "@/lib/store/use-chat-tools-store";
import { toggleSetItem } from "@/lib/toggle-set-item";
import { updateBulkToolSelection } from "@/lib/update-bulk-tool-selection";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Represents chat input selections options.
 *
 * @author Maruf Bepary
 */
export interface ChatInputSelectionsOptions {
  chatId?: string;
  initialSelectedServerIds?: string[];
  initialSelectedTools?: readonly string[] | string[];
  initialSelectedKbs?: string[];
  initialSelectedSkillIds?: string[];
  onKnowledgebaseChange?: (kbIds: string[]) => void;
  initialSubagentsEnabled?: boolean;
  initialSubagentModelId?: string;
  initialSubagentIds?: readonly string[] | string[];
  initialApprovalMode?: ApprovalMode;
  excludedInternalToolIds?: readonly string[];
}

const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_SET = new Set<string>();

function syncServerSelectionForTools(
  setSelectedServerIds: React.Dispatch<React.SetStateAction<Set<string>>>,
  serverId: string,
  nextTools: Set<string>,
) {
  const prefix = `${serverId}:tool:`;
  const hasRemaining = Array.from(nextTools).some((id) =>
    id.startsWith(prefix),
  );
  setSelectedServerIds((prev) => {
    const next = new Set(prev);
    if (hasRemaining) {
      next.add(serverId);
    } else {
      next.delete(serverId);
    }
    return next;
  });
}

/**
 * Custom hook that provides use tool selections functionality.
 *
 * @param initialServerIds - The initial server ids parameter.
 * @param initialTools - The initial tools parameter.
 * @param chatId - Optional chat session identifier for local storage persistence.
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
function useToolSelections(
  initialServerIds?: string[],
  initialTools?: readonly string[] | string[],
  chatId?: string,
  excludedInternalToolIds?: readonly string[],
) {
  const excludedKey = excludedInternalToolIds?.join("::") ?? "";
  const filterExcluded = useCallback(
    (tools: readonly string[]) => {
      if (!excludedInternalToolIds?.length) return [...tools];
      const excluded = new Set(excludedInternalToolIds);
      return tools.filter((t) => !excluded.has(t));
    },
    [excludedInternalToolIds?.length, excludedInternalToolIds],
  );

  const persistedTools = useChatToolsStore((s) =>
    chatId ? s.toolsByChat[chatId] : undefined,
  );

  const effectiveInitialTools = filterExcluded(
    persistedTools !== undefined
      ? persistedTools
      : (initialTools ?? DEFAULT_ENABLED_TOOLS),
  );
  const effectiveInitialServerIds =
    persistedTools !== undefined
      ? extractServerIdsFromTools(persistedTools)
      : initialServerIds;

  const [selectedServerIds, setSelectedServerIds] = useState<Set<string>>(
    () => new Set(effectiveInitialServerIds),
  );
  const [selectedTools, setSelectedTools] = useState<Set<string>>(
    () => new Set(effectiveInitialTools),
  );

  const selectedToolsRef = useRef(selectedTools);
  selectedToolsRef.current = selectedTools;

  const toolSeedKey = `${
    initialTools ? Array.from(initialTools).join("::") : "__default__"
  }::${excludedKey}`;
  const lastToolSeedKey = useRef(toolSeedKey);
  useEffect(() => {
    if (lastToolSeedKey.current === toolSeedKey) return;
    lastToolSeedKey.current = toolSeedKey;
    // If user has customized tools for this chat, do not overwrite with unhydrated defaults
    if (persistedTools !== undefined) return;
    setSelectedTools(
      new Set(filterExcluded(initialTools ?? DEFAULT_ENABLED_TOOLS)),
    );
  }, [toolSeedKey, initialTools, persistedTools, filterExcluded]);

  const serverSeedKey = (initialServerIds ?? EMPTY_STRING_ARRAY).join("::");
  const lastServerSeedKey = useRef(serverSeedKey);
  useEffect(() => {
    if (lastServerSeedKey.current === serverSeedKey) return;
    lastServerSeedKey.current = serverSeedKey;
    if (persistedTools !== undefined) return;
    setSelectedServerIds(new Set(initialServerIds));
  }, [serverSeedKey, initialServerIds, persistedTools]);

  const toggleTool = useCallback(
    (serverId: string, toolName: string) => {
      const toolId = `${serverId}:tool:${toolName}`;
      const nextTools = toggleSetItem(selectedToolsRef.current, toolId);
      selectedToolsRef.current = nextTools;
      setSelectedTools(nextTools);
      syncServerSelectionForTools(setSelectedServerIds, serverId, nextTools);

      if (chatId) {
        useChatToolsStore
          .getState()
          .setChatTools(chatId, Array.from(nextTools));
      }
    },
    [chatId],
  );

  const handleBulkSelect = useCallback(
    (serverId: string, toolNames: string[], select: boolean) => {
      const nextTools = updateBulkToolSelection(
        selectedToolsRef.current,
        serverId,
        toolNames,
        select,
      );
      selectedToolsRef.current = nextTools;
      setSelectedTools(nextTools);
      syncServerSelectionForTools(setSelectedServerIds, serverId, nextTools);

      if (chatId) {
        useChatToolsStore
          .getState()
          .setChatTools(chatId, Array.from(nextTools));
      }
    },
    [chatId],
  );

  return {
    selectedServerIds,
    setSelectedServerIds,
    selectedTools,
    setSelectedTools,
    toggleTool,
    handleBulkSelect,
  };
}

/**
 * Custom hook that provides use knowledgebase selections functionality.
 *
 * @param initialKbs - The initial kbs parameter.
 * @param onKnowledgebaseChange - The on knowledgebase change parameter.
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
function useKnowledgebaseSelections(
  initialKbs?: string[],
  onKnowledgebaseChange?: (kbIds: string[]) => void,
) {
  const [selectedKbs, setSelectedKbs] = useState<Set<string>>(
    () => new Set(initialKbs),
  );
  const selectedKbsRef = useRef(selectedKbs);
  selectedKbsRef.current = selectedKbs;

  const kbSeedKey = (initialKbs ?? EMPTY_STRING_ARRAY).join("::");
  const lastKbSeedKey = useRef(kbSeedKey);
  useEffect(() => {
    if (lastKbSeedKey.current === kbSeedKey) return;
    lastKbSeedKey.current = kbSeedKey;
    const next = new Set(initialKbs);
    selectedKbsRef.current = next;
    setSelectedKbs(next);
  }, [kbSeedKey, initialKbs]);

  const handleToggleKb = useCallback(
    (id: string) => {
      const next = new Set(selectedKbsRef.current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      selectedKbsRef.current = next;
      setSelectedKbs(next);
      onKnowledgebaseChange?.(Array.from(next));
    },
    [onKnowledgebaseChange],
  );

  const handleRemoveKb = useCallback(
    (id: string) => {
      const next = new Set(selectedKbsRef.current);
      next.delete(id);
      selectedKbsRef.current = next;
      setSelectedKbs(next);
      onKnowledgebaseChange?.(Array.from(next));
    },
    [onKnowledgebaseChange],
  );

  const addKbById = useCallback(
    (id: string) => {
      if (selectedKbsRef.current.has(id)) return;
      const next = new Set(selectedKbsRef.current).add(id);
      selectedKbsRef.current = next;
      setSelectedKbs(next);
      onKnowledgebaseChange?.(Array.from(next));
    },
    [onKnowledgebaseChange],
  );

  const onMentionKb = useCallback(
    (kb: { id: string }) => addKbById(kb.id),
    [addKbById],
  );

  return {
    selectedKbs,
    handleToggleKb,
    handleRemoveKb,
    addKbById,
    onMentionKb,
  };
}

/**
 * Custom hook that provides use skill selections functionality.
 *
 * @param initialSkillIds - The initial skill ids parameter.
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
function useSkillSelections(initialSkillIds?: string[]) {
  const [selectedSkills, setSelectedSkills] = useState<Set<string>>(
    () => new Set(initialSkillIds),
  );

  const skillSeedKey = (initialSkillIds ?? EMPTY_STRING_ARRAY).join("::");
  const lastSkillSeedKey = useRef(skillSeedKey);
  useEffect(() => {
    if (lastSkillSeedKey.current === skillSeedKey) return;
    lastSkillSeedKey.current = skillSeedKey;
    setSelectedSkills(new Set(initialSkillIds));
  }, [skillSeedKey, initialSkillIds]);

  const handleToggleSkill = useCallback((id: string) => {
    setSelectedSkills((prev) => toggleSetItem(prev, id));
  }, []);

  const handleRemoveSkill = useCallback((id: string) => {
    setSelectedSkills((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const addSkillById = useCallback((id: string) => {
    setSelectedSkills((prev) => new Set(prev).add(id));
  }, []);

  const onMentionSkill = useCallback(
    (skill: { id: string }) => addSkillById(skill.id),
    [addSkillById],
  );

  const clearSelectedSkills = useCallback(() => {
    setSelectedSkills(EMPTY_SET);
  }, []);

  return {
    selectedSkills,
    handleToggleSkill,
    handleRemoveSkill,
    addSkillById,
    onMentionSkill,
    clearSelectedSkills,
  };
}

/**
 * Custom hook that provides use subagent selections functionality.
 *
 * @param initialSubagentsEnabled - The initial subagents enabled parameter.
 * @param initialSubagentModelId - The initial subagent model id parameter.
 * @param initialSubagentIds - The initial selected subagent IDs parameter.
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
function useSubagentSelections(
  initialSubagentsEnabled?: boolean,
  initialSubagentModelId?: string,
  initialSubagentIds?: readonly string[] | string[],
) {
  const [subagentsEnabled, setSubagentsEnabled] = useState(
    Boolean(initialSubagentsEnabled),
  );
  const [subagentModelId, setSubagentModelId] = useState<string | undefined>(
    initialSubagentModelId,
  );
  const [selectedSubagentIds, setSelectedSubagentIds] = useState<string[]>(() =>
    Array.from(initialSubagentIds ?? LINKABLE_BUILT_IN_AGENT_IDS),
  );
  const [isSubagentDialogOpen, setIsSubagentDialogOpen] = useState(false);

  useEffect(() => {
    setSubagentsEnabled(Boolean(initialSubagentsEnabled));
  }, [initialSubagentsEnabled]);

  useEffect(() => {
    setSubagentModelId(initialSubagentModelId);
  }, [initialSubagentModelId]);

  const subagentIdsSeedKey = (
    initialSubagentIds ?? LINKABLE_BUILT_IN_AGENT_IDS
  ).join("::");
  const lastSubagentIdsSeedKey = useRef(subagentIdsSeedKey);
  useEffect(() => {
    if (lastSubagentIdsSeedKey.current === subagentIdsSeedKey) return;
    lastSubagentIdsSeedKey.current = subagentIdsSeedKey;
    setSelectedSubagentIds(
      Array.from(initialSubagentIds ?? LINKABLE_BUILT_IN_AGENT_IDS),
    );
  }, [subagentIdsSeedKey, initialSubagentIds]);

  const handleToggleSubagentId = useCallback((agentId: string) => {
    setSelectedSubagentIds((prev) =>
      prev.includes(agentId)
        ? prev.filter((id) => id !== agentId)
        : [...prev, agentId],
    );
  }, []);

  const handleSelectSubagentIds = useCallback((agentIds: string[]) => {
    setSelectedSubagentIds([...agentIds]);
  }, []);

  return {
    subagentsEnabled,
    setSubagentsEnabled,
    subagentModelId,
    setSubagentModelId,
    selectedSubagentIds,
    setSelectedSubagentIds,
    handleToggleSubagentId,
    handleSelectSubagentIds,
    isSubagentDialogOpen,
    setIsSubagentDialogOpen,
  };
}

/**
 * Manages per-chat tool execution approval mode (`"ask"` vs `"auto"`),
 * persisted in `useChatToolsStore` across refreshes and new chat creation.
 */
function useApprovalModeSelection(
  chatId?: string,
  initialApprovalMode?: ApprovalMode,
) {
  const persistedMode = useChatToolsStore((s) =>
    chatId ? s.approvalModeByChat[chatId] : undefined,
  );
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(
    () => persistedMode ?? initialApprovalMode ?? "ask",
  );
  const approvalModeRef = useRef(approvalMode);
  approvalModeRef.current = approvalMode;

  const seedKey = `${persistedMode ?? ""}:${initialApprovalMode ?? ""}`;
  const lastSeedKey = useRef(seedKey);
  useEffect(() => {
    if (lastSeedKey.current === seedKey) return;
    lastSeedKey.current = seedKey;
    const next = persistedMode ?? initialApprovalMode ?? "ask";
    approvalModeRef.current = next;
    setApprovalMode(next);
  }, [seedKey, persistedMode, initialApprovalMode]);

  const toggleApprovalMode = useCallback(() => {
    const next: ApprovalMode =
      approvalModeRef.current === "ask" ? "auto" : "ask";
    approvalModeRef.current = next;
    setApprovalMode(next);
    if (chatId) {
      useChatToolsStore.getState().setChatApprovalMode(chatId, next);
    }
  }, [chatId]);

  return { approvalMode, toggleApprovalMode };
}

/**
 * Manages selections of MCP servers, MCP tools, knowledge bases, agent skills,
 * and subagents configuration for the chat input bar.
 */
export function useChatInputSelections(props: ChatInputSelectionsOptions) {
  const tools = useToolSelections(
    props.initialSelectedServerIds,
    props.initialSelectedTools,
    props.chatId,
    props.excludedInternalToolIds,
  );
  const kbs = useKnowledgebaseSelections(
    props.initialSelectedKbs,
    props.onKnowledgebaseChange,
  );
  const skills = useSkillSelections(props.initialSelectedSkillIds);
  const subagents = useSubagentSelections(
    props.initialSubagentsEnabled,
    props.initialSubagentModelId,
    props.initialSubagentIds,
  );
  const approval = useApprovalModeSelection(
    props.chatId,
    props.initialApprovalMode,
  );

  return {
    ...tools,
    ...kbs,
    ...skills,
    ...subagents,
    ...approval,
  };
}
