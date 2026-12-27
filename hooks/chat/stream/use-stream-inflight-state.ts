import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import type {
  CachedStreamStateRefs,
  CachedStreamStateSetters,
} from "@/types/hooks/chat/stream/use-stream-types";
import type { ToolCallState } from "@/types/tool/tool-call";

type InflightStreamPayload = {
  text: string;
  reasoning: string;
  toolCalls: ToolCallState[];
  assistantMessageId: string | null;
  epoch?: number;
};

const INFLIGHT_THROTTLE_MS = 250;
const inflightTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingInflightPayloads = new Map<string, InflightStreamPayload>();
const latestInflightSnapshots = new Map<string, InflightStreamPayload>();

/**
 * Merges a cached streaming prefix with any newer text already accumulated during rejoin.
 * Avoids dropping the prefix if a live delta arrived before mount-time restoration finished.
 */
function mergeStreamText(cached: string, current: string): string {
  if (!cached) return current;
  if (!current) return cached;
  if (current.startsWith(cached) || current.includes(cached)) return current;
  if (cached.startsWith(current)) return cached;
  const maxOverlap = Math.min(cached.length, current.length);
  for (let len = maxOverlap; len > 0; len--) {
    if (cached.endsWith(current.slice(0, len))) {
      return `${cached}${current.slice(len)}`;
    }
  }
  return `${cached}${current}`;
}

/**
 * Flushes pending in-flight state immediately to sessionStorage.
 *
 * @param chatId - Chat identifier
 * @author Maruf Bepary
 */
export function flushInflightState(chatId: string) {
  const payload = pendingInflightPayloads.get(chatId);
  const timer = inflightTimers.get(chatId);
  if (timer) {
    clearTimeout(timer);
    inflightTimers.delete(chatId);
  }
  pendingInflightPayloads.delete(chatId);
  if (!payload) return;
  try {
    sessionStorage.setItem(`chat_inflight_${chatId}`, JSON.stringify(payload));
  } catch {}
}

/**
 * Saves in-flight streaming state to memory immediately and sessionStorage throttled (250ms).
 *
 * @param chatId - Chat identifier
 * @param state - Current text, reasoning, and tool call state
 * @author Maruf Bepary
 */
export function saveInflightState(
  chatId: string,
  state: InflightStreamPayload,
) {
  if (!state) return;
  const snapshot: InflightStreamPayload = {
    ...state,
    epoch: getHydrationEpoch(),
  };
  latestInflightSnapshots.set(chatId, snapshot);
  pendingInflightPayloads.set(chatId, snapshot);
  if (inflightTimers.has(chatId)) return;

  const timer = setTimeout(() => {
    flushInflightState(chatId);
  }, INFLIGHT_THROTTLE_MS);
  inflightTimers.set(chatId, timer);
}

/**
 * Retrieves in-flight streaming state from memory or sessionStorage for the current epoch.
 *
 * @param chatId - Chat identifier
 * @returns Cached state object or null
 * @author Maruf Bepary
 */
function loadInflightState(chatId: string): InflightStreamPayload | null {
  const currentEpoch = getHydrationEpoch();
  const inMemory = latestInflightSnapshots.get(chatId);
  if (inMemory) {
    return inMemory.epoch === undefined || inMemory.epoch === currentEpoch
      ? inMemory
      : null;
  }
  try {
    const raw = sessionStorage.getItem(`chat_inflight_${chatId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as InflightStreamPayload;
    if (parsed.epoch !== undefined && parsed.epoch !== currentEpoch) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Clears in-flight streaming state from memory and sessionStorage when stream finishes or stops.
 * Cancels any active throttle timer for this chat session.
 *
 * @param chatId - Chat identifier
 * @author Maruf Bepary
 */
export function clearInflightState(chatId: string) {
  const timer = inflightTimers.get(chatId);
  if (timer) {
    clearTimeout(timer);
    inflightTimers.delete(chatId);
  }
  pendingInflightPayloads.delete(chatId);
  latestInflightSnapshots.delete(chatId);
  try {
    sessionStorage.removeItem(`chat_inflight_${chatId}`);
  } catch {}
}

/**
 * Clears all in-flight streaming timers, pending payloads, and sessionStorage entries.
 * Used during sign-out and account transitions to prevent cross-session state leaks.
 */
export function clearAllInflightState(): void {
  for (const timer of inflightTimers.values()) {
    clearTimeout(timer);
  }
  inflightTimers.clear();
  pendingInflightPayloads.clear();
  latestInflightSnapshots.clear();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith("chat_inflight_")) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {}
}

/**
 * Restores in-flight state from memory or sessionStorage when rejoining an active chat stream.
 *
 * @param chatId - Chat identifier
 * @param refs - Mutable stream refs bundle
 * @param setters - State setters for restoring UI text and tool calls
 * @author Maruf Bepary
 */
export function restoreCachedStreamState(
  chatId: string,
  refs: CachedStreamStateRefs,
  setters: CachedStreamStateSetters,
) {
  const cached = loadInflightState(chatId);
  if (!cached) return;

  if (
    cached.assistantMessageId &&
    refs.assistantMessageIdRef.current &&
    cached.assistantMessageId !== refs.assistantMessageIdRef.current
  ) {
    return;
  }

  if (cached.text) {
    const merged = mergeStreamText(
      cached.text,
      refs.accumulatedTextRef.current,
    );
    refs.accumulatedTextRef.current = merged;
    setters.setStreamingContent(merged);
  }
  if (cached.reasoning) {
    const merged = mergeStreamText(
      cached.reasoning,
      refs.accumulatedReasoningRef.current,
    );
    refs.accumulatedReasoningRef.current = merged;
    setters.setStreamingReasoning(merged);
  }
  if (Array.isArray(cached.toolCalls) && cached.toolCalls.length > 0) {
    const current = refs.activeToolCallsRef.current;
    if (current.length === 0) {
      refs.activeToolCallsRef.current = cached.toolCalls;
      setters.setActiveToolCalls(cached.toolCalls);
    } else {
      const existingIds = new Set(current.map((tc) => tc.toolCallId));
      const missing = cached.toolCalls.filter(
        (tc) => !existingIds.has(tc.toolCallId),
      );
      if (missing.length > 0) {
        const merged = [...missing, ...current];
        refs.activeToolCallsRef.current = merged;
        setters.setActiveToolCalls(merged);
      }
    }
  }
  if (cached.assistantMessageId && !refs.assistantMessageIdRef.current) {
    refs.assistantMessageIdRef.current = cached.assistantMessageId;
    setters.setAssistantMessageId(cached.assistantMessageId);
  }
}
