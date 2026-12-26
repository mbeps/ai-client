"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { getScratchpadFilesAction } from "@/actions/subagents/get-scratchpad";
import { buildTraceSteps } from "@/lib/chat/build-trace-steps";
import { extractMessageArtifacts } from "@/lib/chat/extract-message-artifacts";
import { extractMessageDownloads } from "@/lib/chat/extract-message-downloads";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { getLogger } from "@/lib/logger";
import type { ScratchpadFile } from "@/types/actions/subagents/get-scratchpad";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Chat } from "@/types/chat/chat";
import type { ChatPanelTab } from "@/types/components/chat/use-chat-artifact-panel";
import type { CommonError } from "@/types/error/common-error";
import type { TraceStep } from "@/types/lib/chat/build-trace-steps";
import type { Message } from "@/types/message/message";
import type { Result } from "@/types/result";
import type { ToolCallState } from "@/types/tool/tool-call";

const log = getLogger(["app", "chat", "artifact-panel"]);

export const FORKS_TAB_ID = "forks" as const;
export const FILES_TAB_ID = "files" as const;
export const NEW_TAB_ID = "new-tab" as const;
const SCRATCHPAD_TAB_PREFIX = "scratchpad:" as const;
const SUBAGENT_TAB_PREFIX = "subagent:" as const;

function getScratchpadTabId(fileId: string): string {
  return `${SCRATCHPAD_TAB_PREFIX}${fileId}`;
}

function getSubagentTabId(toolCallId: string): string {
  return `${SUBAGENT_TAB_PREFIX}${toolCallId}`;
}

function isSystemTabId(id: string): boolean {
  return (
    id === FORKS_TAB_ID ||
    id === FILES_TAB_ID ||
    id === NEW_TAB_ID ||
    id.startsWith(SCRATCHPAD_TAB_PREFIX) ||
    id.startsWith(SUBAGENT_TAB_PREFIX)
  );
}

type SubagentTraceStepData = Extract<TraceStep, { kind: "subagent" }>;

function collectSubagentSteps(
  thread: Message[],
  activeToolCalls: ToolCallState[],
): Map<string, SubagentTraceStepData> {
  const map = new Map<string, SubagentTraceStepData>();
  for (const msg of thread) {
    if (msg.role === "user") continue;
    const parsed = parseMessageMetadata(msg.metadata);
    const steps = buildTraceSteps({
      toolCalls: parsed.toolData?.toolCalls,
      toolResults: parsed.toolData?.toolResults,
    });
    for (const step of steps) {
      if (step.kind === "subagent") {
        map.set(step.toolCallId, step);
      }
    }
  }
  if (activeToolCalls.length > 0) {
    for (const step of buildTraceSteps({ activeToolCalls })) {
      if (step.kind === "subagent") {
        map.set(step.toolCallId, step);
      }
    }
  }
  return map;
}

type MutableToolResult = { toolCallId?: unknown; result?: unknown };

function parseArtifactResultPayload(raw: unknown): {
  parsed: { artifact?: { id?: string; content?: string } } | null;
  isString: boolean;
} {
  let parsed: unknown = raw;
  let isString = false;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
      isString = true;
    } catch {
      return { parsed: null, isString: false };
    }
  }
  return {
    parsed:
      parsed && typeof parsed === "object"
        ? (parsed as { artifact?: { id?: string; content?: string } })
        : null,
    isString,
  };
}

function applyArtifactContent(
  tr: MutableToolResult,
  parsed: { artifact?: { id?: string; content?: string } },
  isString: boolean,
): void {
  if (isString) {
    tr.result = JSON.stringify(parsed);
  } else {
    tr.result = parsed;
  }
}

function updateToolResultArtifact(
  tr: MutableToolResult,
  artifactId: string,
  newContent: string,
): boolean {
  const raw = tr.result;
  const { parsed, isString } = parseArtifactResultPayload(raw);
  if (!parsed || typeof parsed !== "object") return false;

  const target = (parsed.artifact || parsed) as
    | { id?: string; content?: string }
    | undefined;
  if (!target) return false;

  const resolvedId =
    typeof target.id === "string" && target.id.trim()
      ? target.id
      : typeof tr.toolCallId === "string"
        ? `${tr.toolCallId}-artifact`
        : null;
  if (resolvedId !== artifactId) return false;

  target.content = newContent;
  applyArtifactContent(tr, parsed, isString);
  return true;
}

/**
 * Performs mutate artifact content in metadata.
 *
 * @param rawMetadata - Target raw metadata
 * @param artifactId - Target artifact id
 * @param newContent - Target new content
 * @returns The resolved result
 * @author Maruf Bepary
 */
function mutateArtifactContentInMetadata(
  rawMetadata: string,
  artifactId: string,
  newContent: string,
): string | null {
  try {
    const meta = JSON.parse(rawMetadata);
    if (!meta || !Array.isArray(meta.toolResults)) return null;

    let updated = false;
    for (const tr of meta.toolResults) {
      if (updateToolResultArtifact(tr, artifactId, newContent)) {
        updated = true;
      }
    }
    return updated ? JSON.stringify(meta) : null;
  } catch (e) {
    log.error("Failed to update artifact metadata", { error: e });
    return null;
  }
}

/**
 * Checks can update artifact.
 *
 * @param allArtifactsLength - Target all artifacts length
 * @param artifactIndex - Target artifact index
 * @param activeArtifact - Target active artifact
 * @returns The resolved result
 * @author Maruf Bepary
 */
function checkCanUpdateArtifact(
  allArtifactsLength: number,
  artifactIndex: number,
  activeArtifact: ArtifactData | null,
): activeArtifact is ArtifactData & { messageId: string; id: string } {
  if (allArtifactsLength > 1 && artifactIndex !== allArtifactsLength - 1) {
    return false;
  }
  return Boolean(activeArtifact?.messageId && activeArtifact?.id);
}

/**
 * Performs collect message artifacts.
 *
 * @param thread - Array of chat messages in the conversation
 * @returns The resolved result
 * @author Maruf Bepary
 */
function collectMessageArtifacts(thread: Message[]): {
  artifacts: ArtifactData[];
  seenIds: Set<string>;
} {
  const artifacts: ArtifactData[] = [];
  const seenIds = new Set<string>();

  for (const msg of thread) {
    for (const art of extractMessageArtifacts(msg)) {
      const id = art.id || `${msg.id}-art-${artifacts.length}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        artifacts.push({ ...art, id });
      }
    }
    for (const dl of extractMessageDownloads(msg)) {
      if (dl.type !== "spreadsheet" || !dl.attachmentId) continue;
      const id = `att-art:${dl.attachmentId}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        artifacts.push({
          id,
          type: "spreadsheet",
          title: dl.title,
          content: "",
          messageId: msg.id,
          attachmentId: dl.attachmentId,
        });
      }
    }
  }
  return { artifacts, seenIds };
}

const EMPTY_ARTIFACTS: ArtifactData[] = [];
const MERMAID_FENCE_REGEX = /```mermaid\s*\n([\s\S]*?)```/g;

function extractClosedMermaidBlocksKey(
  streamingContent: string | null,
): string {
  if (!streamingContent?.includes("```mermaid")) {
    return "";
  }
  const contents: string[] = [];
  for (const match of streamingContent.matchAll(MERMAID_FENCE_REGEX)) {
    contents.push(match[1].trim());
  }
  return contents.length > 0 ? JSON.stringify(contents) : "";
}

function collectStreamingToolArtifacts(
  activeToolCalls: ToolCallState[] | undefined,
  persistedSeenIds: Set<string>,
  startIndex: number,
): ArtifactData[] {
  if (!activeToolCalls || activeToolCalls.length === 0) {
    return EMPTY_ARTIFACTS;
  }

  const streamingMsg: Message = {
    id: "streaming",
    role: "assistant",
    content: "",
    createdAt: new Date(),
    parentId: null,
    childrenIds: [],
    metadata: null,
  };
  const streamingArtifacts: ArtifactData[] = [];
  const seenIds = new Set(persistedSeenIds);
  for (const art of extractMessageArtifacts(streamingMsg, activeToolCalls)) {
    const id =
      art.id || `streaming-art-${startIndex + streamingArtifacts.length}`;
    if (!seenIds.has(id)) {
      seenIds.add(id);
      streamingArtifacts.push({ ...art, id });
    }
  }
  for (const dl of extractMessageDownloads(streamingMsg, activeToolCalls)) {
    if (dl.type !== "spreadsheet" || !dl.attachmentId) continue;
    const id = `att-art:${dl.attachmentId}`;
    if (!seenIds.has(id)) {
      seenIds.add(id);
      streamingArtifacts.push({
        id,
        type: "spreadsheet",
        title: dl.title,
        content: "",
        messageId: "streaming",
        attachmentId: dl.attachmentId,
      });
    }
  }
  return streamingArtifacts.length > 0 ? streamingArtifacts : EMPTY_ARTIFACTS;
}

function buildStreamingMermaidArtifacts(
  closedMermaidBlocksKey: string,
  existingArtifacts: ArtifactData[],
  seenIds: Set<string>,
  streamingMessageId?: string | null,
): ArtifactData[] {
  if (!closedMermaidBlocksKey) return EMPTY_ARTIFACTS;
  const blocks = JSON.parse(closedMermaidBlocksKey) as string[];
  const result: ArtifactData[] = [];
  blocks.forEach((content, i) => {
    const id = streamingMessageId
      ? `${streamingMessageId}-mermaid-${i}`
      : `streaming-mermaid-${i}`;
    const alreadyExists =
      seenIds.has(id) ||
      existingArtifacts.some((a) => a.content.trim() === content);
    if (!alreadyExists) {
      result.push({
        id,
        type: "mermaid",
        title: i === 0 ? "Mermaid Diagram" : `Mermaid Diagram ${i + 1}`,
        content,
        messageId: streamingMessageId ?? "streaming",
      });
    }
  });
  return result.length > 0 ? result : EMPTY_ARTIFACTS;
}

/**
 * Finds artifact index.
 *
 * @param artifacts - Target artifacts
 * @param target - Target target
 * @returns The resolved result
 * @author Maruf Bepary
 */
function findArtifactIndex(
  artifacts: ArtifactData[],
  target: ArtifactData,
): number {
  return artifacts.findIndex(
    (a) =>
      a.id === target.id ||
      (a.messageId === target.messageId && a.title === target.title) ||
      (a.messageId === "streaming" &&
        a.type === target.type &&
        a.title === target.title &&
        a.content === target.content),
  );
}

function resolveNextActiveAfterClose(
  openTabIds: string[],
  closingId: string,
  activeTabId: string | null,
): {
  nextOpenIds: string[];
  nextActiveId: string | null;
  shouldClose: boolean;
} {
  const closingIdx = openTabIds.indexOf(closingId);
  if (closingIdx < 0) {
    return {
      nextOpenIds: openTabIds,
      nextActiveId: activeTabId,
      shouldClose: false,
    };
  }
  const nextOpenIds = openTabIds.filter((id) => id !== closingId);
  if (nextOpenIds.length === 0) {
    return { nextOpenIds, nextActiveId: null, shouldClose: true };
  }
  if (activeTabId !== closingId) {
    return { nextOpenIds, nextActiveId: activeTabId, shouldClose: false };
  }
  const nextIdx = Math.min(closingIdx, nextOpenIds.length - 1);
  return {
    nextOpenIds,
    nextActiveId: nextOpenIds[nextIdx],
    shouldClose: false,
  };
}

/**
 * Updates artifact metadata.
 *
 * @param chat - Target chat
 * @param chatId - Chat session identifier
 * @param activeArtifact - Target active artifact
 * @param newContent - Target new content
 * @param updateMessageMetadataDb - Target update message metadata db
 * @returns The resolved result
 * @author Maruf Bepary
 */
function updateArtifactMetadata(
  chat: Chat | undefined,
  chatId: string,
  activeArtifact: ArtifactData | null,
  newContent: string,
  updateMessageMetadataDb: (
    chatId: string,
    messageId: string,
    metadata: string,
  ) => Promise<Result<unknown, CommonError> | undefined> | undefined,
): void {
  if (!activeArtifact?.messageId || !activeArtifact?.id) return;
  const msg = chat?.messages[activeArtifact.messageId];
  if (!msg?.metadata) return;

  const updatedMeta = mutateArtifactContentInMetadata(
    msg.metadata,
    activeArtifact.id,
    newContent,
  );
  if (updatedMeta) {
    void Promise.resolve(
      updateMessageMetadataDb(chatId, msg.id, updatedMeta),
    ).then((res) => {
      if (res && typeof res === "object" && "ok" in res && !res.ok) {
        toast.error(res.error?.message || "Failed to save artifact changes");
      }
    });
  }
}

/**
 * Manages artifact panel display, active index, chat switch resets, and updates.
 *
 * @param chatId - Chat session identifier
 * @param chat - Target chat
 * @param thread - Array of chat messages in the conversation
 * @param activeToolCalls - Target active tool calls
 * @param streamingContent - Target streaming content
 * @param updateMessageMetadataDb - Target update message metadata db
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useChatArtifactPanel(
  chatId: string,
  chat: Chat | undefined,
  thread: Message[],
  activeToolCalls: ToolCallState[],
  streamingContent: string | null,
  updateMessageMetadataDb: (
    chatId: string,
    messageId: string,
    metadata: string,
  ) => Promise<Result<unknown, CommonError> | undefined> | undefined,
  streamingMessageId?: string | null,
) {
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [isArtifactOpen, setIsArtifactOpen] = useState(false);
  const [scratchpadMetaById, setScratchpadMetaById] = useState<
    Record<
      string,
      { file: ScratchpadFile; messageId: string; chatId?: string } | undefined
    >
  >({});
  const [subagentMetaById, setSubagentMetaById] = useState<
    Record<
      string,
      | {
          toolCallId: string;
          messageId?: string;
          chatId?: string;
          label: string;
        }
      | undefined
    >
  >({});
  const [prevArtifactsLength, setPrevArtifactsLength] = useState(0);
  const [prevChatId, setPrevChatId] = useState(chatId);

  // Reset tab state on chat switch
  if (chatId !== prevChatId) {
    setPrevChatId(chatId);
    setPrevArtifactsLength(0);
    setOpenTabIds([]);
    setActiveTabId(null);
    setScratchpadMetaById({});
    setSubagentMetaById({});
    setIsArtifactOpen(false);
  }

  const persistedArtifacts = useMemo(
    () => collectMessageArtifacts(thread),
    [thread],
  );

  const streamingToolArtifacts = useMemo(
    () =>
      collectStreamingToolArtifacts(
        activeToolCalls,
        persistedArtifacts.seenIds,
        persistedArtifacts.artifacts.length,
      ),
    [
      activeToolCalls,
      persistedArtifacts.seenIds,
      persistedArtifacts.artifacts.length,
    ],
  );

  const closedMermaidBlocksKey = useMemo(
    () => extractClosedMermaidBlocksKey(streamingContent),
    [streamingContent],
  );

  const streamingMermaidArtifacts = useMemo(() => {
    const existing =
      streamingToolArtifacts.length === 0
        ? persistedArtifacts.artifacts
        : [...persistedArtifacts.artifacts, ...streamingToolArtifacts];
    return buildStreamingMermaidArtifacts(
      closedMermaidBlocksKey,
      existing,
      persistedArtifacts.seenIds,
      streamingMessageId,
    );
  }, [
    closedMermaidBlocksKey,
    persistedArtifacts.artifacts,
    persistedArtifacts.seenIds,
    streamingToolArtifacts,
    streamingMessageId,
  ]);

  const allArtifacts = useMemo(() => {
    if (
      streamingToolArtifacts.length === 0 &&
      streamingMermaidArtifacts.length === 0
    ) {
      return persistedArtifacts.artifacts;
    }
    return [
      ...persistedArtifacts.artifacts,
      ...streamingToolArtifacts,
      ...streamingMermaidArtifacts,
    ];
  }, [
    persistedArtifacts.artifacts,
    streamingToolArtifacts,
    streamingMermaidArtifacts,
  ]);

  const allArtifactsRef = useRef(allArtifacts);
  useEffect(() => {
    allArtifactsRef.current = allArtifacts;
  }, [allArtifacts]);

  const artifactById = useMemo(
    () => new Map(allArtifacts.map((artifact) => [artifact.id, artifact])),
    [allArtifacts],
  );

  // Sync open tabs when artifacts appear, grow, or any open non-system tab disappears
  const hasStaleOpenTab = openTabIds.some(
    (id) => !isSystemTabId(id) && !artifactById.has(id),
  );
  if (allArtifacts.length !== prevArtifactsLength || hasStaleOpenTab) {
    const systemOpenIds = openTabIds.filter(isSystemTabId);
    const mermaidArtifacts = allArtifacts.filter((a) => a.type === "mermaid");
    let nextActiveTabId = activeTabId;
    const migratedIds: string[] = [];
    for (const id of openTabIds) {
      if (isSystemTabId(id) || artifactById.has(id)) {
        if (!migratedIds.includes(id)) migratedIds.push(id);
        continue;
      }
      // Migrate ephemeral `streaming-mermaid-<i>` tabs to their persisted artifact ID.
      const match = /^streaming-mermaid-(\d+)$/.exec(id);
      if (match) {
        const persisted = mermaidArtifacts[Number(match[1])];
        if (persisted && !migratedIds.includes(persisted.id)) {
          migratedIds.push(persisted.id);
          if (nextActiveTabId === id) {
            nextActiveTabId = persisted.id;
          }
        }
      }
    }
    const validOpenIds = migratedIds;
    setPrevArtifactsLength(allArtifacts.length);

    if (allArtifacts.length === 0) {
      if (systemOpenIds.length > 0) {
        setOpenTabIds(systemOpenIds);
        if (!activeTabId || !systemOpenIds.includes(activeTabId)) {
          setActiveTabId(systemOpenIds[systemOpenIds.length - 1]);
        }
      } else {
        setOpenTabIds([]);
        setActiveTabId(null);
        setIsArtifactOpen(false);
      }
    } else if (allArtifacts.length > prevArtifactsLength) {
      const latestId = allArtifacts[allArtifacts.length - 1].id;
      const nextOpenIds = validOpenIds.includes(latestId)
        ? validOpenIds
        : [...validOpenIds, latestId];
      setOpenTabIds(nextOpenIds);
      setActiveTabId(latestId);
      setIsArtifactOpen(true);
    } else if (
      validOpenIds.length !== openTabIds.length ||
      validOpenIds.some((id, idx) => id !== openTabIds[idx])
    ) {
      if (validOpenIds.length === 0) {
        const fallbackId = allArtifacts[allArtifacts.length - 1].id;
        setOpenTabIds([fallbackId]);
        setActiveTabId(fallbackId);
      } else {
        setOpenTabIds(validOpenIds);
        if (!nextActiveTabId || !validOpenIds.includes(nextActiveTabId)) {
          setActiveTabId(validOpenIds[validOpenIds.length - 1]);
        } else if (nextActiveTabId !== activeTabId) {
          setActiveTabId(nextActiveTabId);
        }
      }
    }
  }

  const openTabs = useMemo<ChatPanelTab[]>(() => {
    const tabs: ChatPanelTab[] = [];
    for (const id of openTabIds) {
      if (id === FORKS_TAB_ID) {
        tabs.push({ id: FORKS_TAB_ID, kind: "forks" });
        continue;
      }
      if (id === FILES_TAB_ID) {
        tabs.push({ id: FILES_TAB_ID, kind: "files" });
        continue;
      }
      if (id === NEW_TAB_ID) {
        tabs.push({ id: NEW_TAB_ID, kind: "new" });
        continue;
      }
      if (id.startsWith(SCRATCHPAD_TAB_PREFIX)) {
        const meta = scratchpadMetaById[id];
        if (meta) {
          tabs.push({
            id,
            kind: "scratchpad",
            file: meta.file,
            messageId: meta.messageId,
            chatId: meta.chatId,
          });
        }
        continue;
      }
      if (id.startsWith(SUBAGENT_TAB_PREFIX)) {
        const meta = subagentMetaById[id];
        if (meta) {
          tabs.push({
            id,
            kind: "subagent",
            toolCallId: meta.toolCallId,
            messageId: meta.messageId,
            chatId: meta.chatId,
            label: meta.label,
          });
        }
        continue;
      }
      const artifact = artifactById.get(id);
      if (artifact) {
        tabs.push({ id, kind: "artifact", artifact });
      }
    }
    return tabs;
  }, [openTabIds, artifactById, scratchpadMetaById, subagentMetaById]);

  const subagentStepByToolCallId = useMemo(
    () => collectSubagentSteps(thread, activeToolCalls),
    [thread, activeToolCalls],
  );

  const activeTab = useMemo(
    () => openTabs.find((t) => t.id === activeTabId) ?? null,
    [openTabs, activeTabId],
  );

  const activeSubagentStep =
    activeTab?.kind === "subagent"
      ? (subagentStepByToolCallId.get(activeTab.toolCallId) ?? null)
      : null;

  const activeSubagentToolCallId =
    isArtifactOpen && activeTab?.kind === "subagent"
      ? activeTab.toolCallId
      : null;

  const hasForksTab = openTabIds.includes(FORKS_TAB_ID);

  const artifactIndex = useMemo(() => {
    if (!activeTabId) return -1;
    return allArtifacts.findIndex((a) => a.id === activeTabId);
  }, [allArtifacts, activeTabId]);

  const activeArtifact =
    artifactIndex >= 0 && artifactIndex < allArtifacts.length
      ? allArtifacts[artifactIndex]
      : null;

  const setArtifactIndex = useCallback((index: number) => {
    const target = allArtifactsRef.current[index];
    if (!target) {
      setActiveTabId(null);
      return;
    }
    setOpenTabIds((prev) =>
      prev.includes(target.id) ? prev : [...prev, target.id],
    );
    setActiveTabId(target.id);
  }, []);

  const handleSelectTab = useCallback((tabId: string) => {
    setActiveTabId(tabId);
    setIsArtifactOpen(true);
  }, []);

  const handleOpenArtifactTab = useCallback((artifactId: string) => {
    if (!allArtifactsRef.current.some((a) => a.id === artifactId)) return;
    setOpenTabIds((prev) =>
      prev.includes(artifactId) ? prev : [...prev, artifactId],
    );
    setActiveTabId(artifactId);
    setIsArtifactOpen(true);
  }, []);

  const handleOpenForksTab = useCallback(() => {
    setOpenTabIds((prev) =>
      prev.includes(FORKS_TAB_ID) ? prev : [...prev, FORKS_TAB_ID],
    );
    setActiveTabId(FORKS_TAB_ID);
    setIsArtifactOpen(true);
  }, []);

  const handleOpenFilesTab = useCallback(() => {
    setOpenTabIds((prev) =>
      prev.includes(FILES_TAB_ID) ? prev : [...prev, FILES_TAB_ID],
    );
    setActiveTabId(FILES_TAB_ID);
    setIsArtifactOpen(true);
  }, []);

  const handleOpenNewTab = useCallback(() => {
    setOpenTabIds((prev) =>
      prev.includes(NEW_TAB_ID) ? prev : [...prev, NEW_TAB_ID],
    );
    setActiveTabId(NEW_TAB_ID);
    setIsArtifactOpen(true);
  }, []);

  const isMountedRef = useRef(true);
  const activeChatIdRef = useRef(chatId);
  activeChatIdRef.current = chatId;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleOpenScratchpadTab = useCallback(
    async (messageId: string, scratchpadChatId?: string, fileId?: string) => {
      if (!messageId || messageId === "streaming") return;
      const requestChatId = activeChatIdRef.current;
      try {
        const res = scratchpadChatId
          ? await getScratchpadFilesAction(scratchpadChatId, messageId)
          : await getScratchpadFilesAction(messageId);
        if (
          !isMountedRef.current ||
          activeChatIdRef.current !== requestChatId
        ) {
          return;
        }
        if (!res.ok) {
          toast.error(res.error.message || "Failed to load scratchpad files");
          return;
        }
        const files = fileId
          ? res.value.filter((f) => f.id === fileId)
          : res.value;
        if (files.length === 0) {
          toast.info("No scratchpad files recorded for this turn.");
          return;
        }
        const tabIds = files.map((file) => getScratchpadTabId(file.id));
        setScratchpadMetaById((prev) => {
          const next = { ...prev };
          for (const file of files) {
            next[getScratchpadTabId(file.id)] = {
              file,
              messageId,
              chatId: scratchpadChatId,
            };
          }
          return next;
        });
        setOpenTabIds((prev) => {
          const next = [...prev];
          for (const id of tabIds) {
            if (!next.includes(id)) next.push(id);
          }
          return next;
        });
        setActiveTabId(tabIds[0]);
        setIsArtifactOpen(true);
      } catch (err) {
        if (
          !isMountedRef.current ||
          activeChatIdRef.current !== requestChatId
        ) {
          return;
        }
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to load scratchpad files",
        );
      }
    },
    [],
  );

  const handleRefreshScratchpadFile = useCallback(
    async (fileId: string, messageId: string, scratchpadChatId?: string) => {
      const requestChatId = activeChatIdRef.current;
      try {
        const res = scratchpadChatId
          ? await getScratchpadFilesAction(scratchpadChatId, messageId)
          : await getScratchpadFilesAction(messageId);
        if (
          !isMountedRef.current ||
          activeChatIdRef.current !== requestChatId
        ) {
          return;
        }
        if (!res.ok) {
          toast.error(res.error.message || "Failed to refresh scratchpad file");
          return;
        }
        setScratchpadMetaById((prev) => {
          const next = { ...prev };
          for (const file of res.value) {
            const tabId = getScratchpadTabId(file.id);
            if (next[tabId] || file.id === fileId) {
              next[tabId] = {
                file,
                messageId,
                chatId: scratchpadChatId,
              };
            }
          }
          return next;
        });
      } catch (err) {
        if (
          !isMountedRef.current ||
          activeChatIdRef.current !== requestChatId
        ) {
          return;
        }
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to refresh scratchpad file",
        );
      }
    },
    [],
  );

  const handleOpenSubagentTab = useCallback(
    (
      toolCallId: string,
      meta?: { messageId?: string; chatId?: string; label?: string },
    ) => {
      const tabId = getSubagentTabId(toolCallId);
      setSubagentMetaById((prev) => ({
        ...prev,
        [tabId]: {
          toolCallId,
          messageId: meta?.messageId,
          chatId: meta?.chatId,
          label: meta?.label || "Subagent",
        },
      }));
      setOpenTabIds((prev) => (prev.includes(tabId) ? prev : [...prev, tabId]));
      setActiveTabId(tabId);
      setIsArtifactOpen(true);
    },
    [],
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const { nextOpenIds, nextActiveId, shouldClose } =
        resolveNextActiveAfterClose(openTabIds, tabId, activeTabId);
      setOpenTabIds(nextOpenIds);
      setActiveTabId(nextActiveId);
      if (shouldClose) {
        setIsArtifactOpen(false);
      }
    },
    [openTabIds, activeTabId],
  );

  const handleToggleArtifact = useCallback(
    (artifact: ArtifactData) => {
      const targetIdx = findArtifactIndex(allArtifactsRef.current, artifact);
      if (targetIdx < 0) return;
      const targetId = allArtifactsRef.current[targetIdx].id;

      if (isArtifactOpen && activeTabId === targetId) {
        setIsArtifactOpen(false);
        return;
      }
      setOpenTabIds((prev) =>
        prev.includes(targetId) ? prev : [...prev, targetId],
      );
      setActiveTabId(targetId);
      setIsArtifactOpen(true);
    },
    [isArtifactOpen, activeTabId],
  );

  const handleUpdateArtifact = useCallback(
    (newContent: string) => {
      if (
        !checkCanUpdateArtifact(
          allArtifacts.length,
          artifactIndex,
          activeArtifact,
        )
      ) {
        return;
      }

      updateArtifactMetadata(
        chat,
        chatId,
        activeArtifact,
        newContent,
        updateMessageMetadataDb,
      );
    },
    [
      activeArtifact,
      allArtifacts.length,
      artifactIndex,
      chat,
      chatId,
      updateMessageMetadataDb,
    ],
  );

  const handleReopen = useCallback(() => {
    const validOpenIds = openTabIds.filter(
      (id) =>
        isSystemTabId(id) || allArtifactsRef.current.some((a) => a.id === id),
    );
    if (
      validOpenIds.length > 0 &&
      (!activeTabId || !validOpenIds.includes(activeTabId))
    ) {
      setActiveTabId(validOpenIds[validOpenIds.length - 1]);
    }
    setIsArtifactOpen(true);
  }, [openTabIds, activeTabId]);

  return {
    artifactIndex,
    setArtifactIndex,
    isArtifactOpen,
    setIsArtifactOpen,
    allArtifacts,
    activeArtifact,
    activeTab,
    hasForksTab,
    openTabs,
    activeTabId,
    handleSelectTab,
    handleOpenArtifactTab,
    handleOpenForksTab,
    handleOpenFilesTab,
    handleOpenNewTab,
    handleOpenScratchpadTab,
    handleRefreshScratchpadFile,
    handleOpenSubagentTab,
    activeSubagentStep,
    activeSubagentToolCallId,
    handleCloseTab,
    handleToggleArtifact,
    handleUpdateArtifact,
    handleReopen,
  };
}
