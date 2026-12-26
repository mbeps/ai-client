"use client";

import { useRealtime } from "inngest/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAccessOrNotFoundError } from "@/lib/error/is-access-or-not-found-error";
import { getRealtimeApiBaseUrl } from "@/lib/inngest/realtime-url";
import type { UseInngestRealtimeMessagesParams } from "@/types/hooks/use-inngest-realtime-messages";

/**
 * Forwards unseen object messages from a realtime batch to `onEvent`,
 * tracking processed references in `processedSet` to prevent duplicates.
 */
function processBatch<TEvent>(
  batch: readonly unknown[],
  processedSet: WeakSet<object>,
  onEvent: (event: TEvent) => void,
): void {
  for (const msg of batch) {
    if (msg && typeof msg === "object" && !processedSet.has(msg)) {
      processedSet.add(msg);
      const data = (msg as { data?: unknown }).data;
      if (data) {
        onEvent(data as TEvent);
      }
    }
  }
}

/**
 * Shared Inngest Realtime subscription hook providing O(Δ) cursor slicing on
 * `messages.all`, `messages.delta` fallback, WeakSet deduplication, ref-stored
 * `onEvent` forwarding, and optional 401/403/404 token short-circuiting.
 */
export function useInngestRealtimeMessages<
  TEvent,
  TChannel extends NonNullable<Parameters<typeof useRealtime>[0]["channel"]>,
  TTopics extends readonly string[],
>({
  channelKey,
  channel,
  topics,
  token,
  enabled,
  onEvent,
  onAccessDenied,
}: UseInngestRealtimeMessagesParams<TEvent, TChannel, TTopics>) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const onAccessDeniedRef = useRef(onAccessDenied);
  onAccessDeniedRef.current = onAccessDenied;

  const currentChannelKeyRef = useRef(channelKey);
  currentChannelKeyRef.current = channelKey;

  const lastProcessedIndexRef = useRef(0);
  const processedMessagesRef = useRef<WeakSet<object>>(new WeakSet());
  const prevChannelKeyRef = useRef(channelKey);
  const [blockedChannelKey, setBlockedChannelKey] = useState<string | null>(
    null,
  );

  const wrappedToken = useCallback(async () => {
    try {
      return await token();
    } catch (err: unknown) {
      // Ignore rejections from a channel the user has already switched away from.
      if (
        currentChannelKeyRef.current === channelKey &&
        onAccessDeniedRef.current &&
        isAccessOrNotFoundError(err)
      ) {
        setBlockedChannelKey(channelKey);
        onAccessDeniedRef.current();
      }
      throw err;
    }
  }, [channelKey, token]);

  const apiBaseUrl = useMemo(() => getRealtimeApiBaseUrl(), []);

  const realtime = useRealtime({
    channel,
    topics,
    token: wrappedToken as Parameters<typeof useRealtime>[0]["token"],
    enabled: enabled && blockedChannelKey !== channelKey,
    historyLimit: null,
    pauseOnHidden: false,
    apiBaseUrl,
  });

  useEffect(() => {
    if (prevChannelKeyRef.current !== channelKey) {
      prevChannelKeyRef.current = channelKey;
      lastProcessedIndexRef.current = 0;
      processedMessagesRef.current = new WeakSet();
    }

    const all = realtime.messages.all;
    if (all && all.length > 0) {
      if (all.length < lastProcessedIndexRef.current) {
        lastProcessedIndexRef.current = 0;
      }
      if (all.length > lastProcessedIndexRef.current) {
        processBatch(
          all.slice(lastProcessedIndexRef.current),
          processedMessagesRef.current,
          onEventRef.current,
        );
        lastProcessedIndexRef.current = all.length;
      }
      return;
    }

    const delta = realtime.messages.delta;
    if (delta && delta.length > 0) {
      processBatch(delta, processedMessagesRef.current, onEventRef.current);
    }
  }, [channelKey, realtime.messages.all, realtime.messages.delta]);

  return realtime;
}
