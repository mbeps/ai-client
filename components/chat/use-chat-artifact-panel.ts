"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { extractMessageArtifacts } from "@/lib/chat/extract-message-artifacts";
import { getLogger } from "@/lib/logger";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Chat } from "@/types/chat/chat";
import type { CommonError } from "@/types/error/common-error";
import type { Message } from "@/types/message/message";
import type { Result } from "@/types/result";
import type { ToolCallState } from "@/types/tool/tool-call";

const log = getLogger(["app", "chat", "artifact-panel"]);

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
  return streamingArtifacts.length > 0 ? streamingArtifacts : EMPTY_ARTIFACTS;
}

function buildStreamingMermaidArtifacts(
  closedMermaidBlocksKey: string,
  existingArtifacts: ArtifactData[],
  seenIds: Set<string>,
): ArtifactData[] {
  if (!closedMermaidBlocksKey) return EMPTY_ARTIFACTS;
  const blocks = JSON.parse(closedMermaidBlocksKey) as string[];
  const result: ArtifactData[] = [];
  blocks.forEach((content, i) => {
    const id = `streaming-mermaid-${i}`;
    const alreadyExists =
      seenIds.has(id) ||
      existingArtifacts.some((a) => a.content.trim() === content);
    if (!alreadyExists) {
      result.push({
        id,
        type: "mermaid",
        title: i === 0 ? "Mermaid Diagram" : `Mermaid Diagram ${i + 1}`,
        content,
        messageId: "streaming",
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

/**
 * Applies next artifact state.
 *
 * @param next - Target next
 * @param setArtifactIndex - Target set artifact index
 * @param setIsArtifactOpen - Target set is artifact open
 * @returns The resolved result
 * @author Maruf Bepary
 */
function applyNextArtifactState(
  next: { nextIndex: number; shouldOpen?: boolean } | null,
  setArtifactIndex: (idx: number) => void,
  setIsArtifactOpen: (open: boolean) => void,
): void {
  if (!next) return;
  setArtifactIndex(next.nextIndex);
  if (typeof next.shouldOpen === "boolean") {
    setIsArtifactOpen(next.shouldOpen);
  }
}

/**
 * Resolves reopen index.
 *
 * @param currentIndex - Target current index
 * @param totalArtifacts - Target total artifacts
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveReopenIndex(
  currentIndex: number,
  totalArtifacts: number,
): number {
  if (currentIndex < 0 && totalArtifacts > 0) {
    return totalArtifacts - 1;
  }
  return currentIndex;
}

/**
 * Resolves next artifact state.
 *
 * @param currentLength - Target current length
 * @param prevLength - Target prev length
 * @param currentIndex - Target current index
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveNextArtifactState(
  currentLength: number,
  prevLength: number,
  currentIndex: number,
): { nextIndex: number; shouldOpen?: boolean } | null {
  if (currentLength === prevLength) return null;
  if (currentLength > prevLength) {
    return { nextIndex: currentLength - 1, shouldOpen: true };
  }
  if (currentLength === 0) {
    return { nextIndex: -1, shouldOpen: false };
  }
  if (currentIndex >= currentLength) {
    return { nextIndex: currentLength - 1 };
  }
  return null;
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
) {
  const [artifactIndex, setArtifactIndex] = useState<number>(-1);
  const [isArtifactOpen, setIsArtifactOpen] = useState(false);
  const [prevArtifactsLength, setPrevArtifactsLength] = useState(0);
  const [prevChatId, setPrevChatId] = useState(chatId);

  // Reset artifact states on chat switch
  if (chatId !== prevChatId) {
    setPrevChatId(chatId);
    setPrevArtifactsLength(0);
    setArtifactIndex(-1);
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
    );
  }, [
    closedMermaidBlocksKey,
    persistedArtifacts.artifacts,
    persistedArtifacts.seenIds,
    streamingToolArtifacts,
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

  const activeArtifact =
    artifactIndex >= 0 && artifactIndex < allArtifacts.length
      ? allArtifacts[artifactIndex]
      : null;

  // Auto-open when artifacts appear / increase and clamp active index
  if (allArtifacts.length !== prevArtifactsLength) {
    const nextState = resolveNextArtifactState(
      allArtifacts.length,
      prevArtifactsLength,
      artifactIndex,
    );
    setPrevArtifactsLength(allArtifacts.length);
    applyNextArtifactState(nextState, setArtifactIndex, setIsArtifactOpen);
  }

  const handleToggleArtifact = useCallback(
    (artifact: ArtifactData) => {
      const targetIdx = findArtifactIndex(allArtifactsRef.current, artifact);
      if (targetIdx < 0) return;

      if (isArtifactOpen && artifactIndex === targetIdx) {
        setIsArtifactOpen(false);
        return;
      }
      setArtifactIndex(targetIdx);
      setIsArtifactOpen(true);
    },
    [isArtifactOpen, artifactIndex],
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
    setArtifactIndex((prev) => resolveReopenIndex(prev, allArtifacts.length));
    setIsArtifactOpen(true);
  }, [allArtifacts.length]);

  return {
    artifactIndex,
    setArtifactIndex,
    isArtifactOpen,
    setIsArtifactOpen,
    allArtifacts,
    activeArtifact,
    handleToggleArtifact,
    handleUpdateArtifact,
    handleReopen,
  };
}
