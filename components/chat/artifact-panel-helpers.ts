import { toast } from "sonner";
import { buildTraceSteps } from "@/lib/chat/build-trace-steps";
import { extractMessageArtifacts } from "@/lib/chat/extract-message-artifacts";
import { extractMessageDownloads } from "@/lib/chat/extract-message-downloads";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { getLogger } from "@/lib/logger";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Chat } from "@/types/chat/chat";
import type { CommonError } from "@/types/error/common-error";
import type { TraceStep } from "@/types/lib/chat/build-trace-steps";
import type { Message } from "@/types/message/message";
import type { Result } from "@/types/result";
import type { ToolCallState } from "@/types/tool/tool-call";

const log = getLogger(["app", "chat", "artifact-panel"]);

/** Tab identifier for the conversation forks panel inside the artifact drawer. */
export const FORKS_TAB_ID = "forks" as const;
/** Tab identifier for the chat files panel inside the artifact drawer. */
export const FILES_TAB_ID = "files" as const;
/** Tab identifier for the empty new-tab launcher inside the artifact drawer. */
export const NEW_TAB_ID = "new-tab" as const;
/** Prefix used to construct tab identifiers for scratchpad file tabs. */
export const SCRATCHPAD_TAB_PREFIX = "scratchpad:" as const;
/** Prefix used to construct tab identifiers for subagent trace tabs. */
export const SUBAGENT_TAB_PREFIX = "subagent:" as const;

/**
 * Builds the artifact drawer tab identifier for a scratchpad file.
 */
export function getScratchpadTabId(fileId: string): string {
  return `${SCRATCHPAD_TAB_PREFIX}${fileId}`;
}

/**
 * Builds the artifact drawer tab identifier for a subagent tool call.
 */
export function getSubagentTabId(toolCallId: string): string {
  return `${SUBAGENT_TAB_PREFIX}${toolCallId}`;
}

/**
 * Returns whether the given tab identifier refers to a built-in system tab rather than an artifact.
 */
export function isSystemTabId(id: string): boolean {
  return (
    id === FORKS_TAB_ID ||
    id === FILES_TAB_ID ||
    id === NEW_TAB_ID ||
    id.startsWith(SCRATCHPAD_TAB_PREFIX) ||
    id.startsWith(SUBAGENT_TAB_PREFIX)
  );
}

/**
 * Narrowed trace step type representing a subagent execution.
 */
type SubagentTraceStepData = Extract<TraceStep, { kind: "subagent" }>;

/**
 * Collects all subagent trace steps from the given list of chat messages.
 */
export function collectSubagentSteps(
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

/**
 * Loosely typed tool result shape mutated when applying live artifact updates.
 */
type MutableToolResult = { toolCallId?: unknown; result?: unknown };

/**
 * Parses a raw tool result payload into structured artifact content and optional metadata.
 */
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

/**
 * Applies updated content and title fields to an artifact entry in place.
 */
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

/**
 * Updates matching artifact fields inside a serialized tool result payload.
 */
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
 * Mutates matching artifact content inside a serialized message metadata JSON string.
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
 * Checks whether the currently active artifact is editable (latest version with IDs).
 */
export function checkCanUpdateArtifact(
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
 * Collects deduplicated artifacts and spreadsheet download artifacts from a message thread.
 */
export function collectMessageArtifacts(thread: Message[]): {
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

/**
 * Computes a stable cache key for all closed Mermaid fenced code blocks in the given text.
 */
export function extractClosedMermaidBlocksKey(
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

/**
 * Extracts artifact records created by streaming tool calls in the active message.
 */
export function collectStreamingToolArtifacts(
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

/**
 * Builds preview artifact entries for closed Mermaid code blocks found in streaming text.
 */
export function buildStreamingMermaidArtifacts(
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
 * Finds the index of a target artifact by ID, message+title, or streaming snapshot.
 */
export function findArtifactIndex(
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
 * Determines which tab should become active after closing the specified artifact tab.
 */
export function resolveNextActiveAfterClose(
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
 * Persists edited artifact content into the owning message's metadata JSON.
 */
export function updateArtifactMetadata(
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
