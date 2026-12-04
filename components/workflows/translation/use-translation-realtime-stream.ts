"use client";

import { useRealtime } from "inngest/react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { getLatestTranslationAction } from "@/actions/workflows/get-latest-translation";
import { getTranslationRealtimeToken } from "@/actions/workflows/get-translation-realtime-token";
import {
  applyTranslationRealtimeEvent,
  type RealtimeTranslationEvent,
} from "@/components/workflows/translation/translation-helpers";
import { getRealtimeApiBaseUrl } from "@/lib/inngest/realtime-url";
import { translationChannel } from "@/lib/inngest/translation-channel";

/**
 * Represents use translation realtime stream params.
 *
 * @author Maruf Bepary
 */
export interface UseTranslationRealtimeStreamParams {
  activeTranslationId: string | null;
  isLoading: boolean;
  setTranslatedText: React.Dispatch<React.SetStateAction<string>>;
  setIsLoading: (loading: boolean) => void;
}

/**
 * Performs process new realtime messages.
 *
 * @param allMessages - Target all messages
 * @param lastIndex - Target last index
 * @param setTranslatedText - Target set translated text
 * @param setIsLoading - Target set is loading
 * @returns The resolved result
 * @author Maruf Bepary
 */
function processNewRealtimeMessages(
  allMessages: readonly unknown[],
  lastIndex: number,
  setTranslatedText: React.Dispatch<React.SetStateAction<string>>,
  setIsLoading: (loading: boolean) => void,
): number {
  const startIndex = allMessages.length < lastIndex ? 0 : lastIndex;
  for (let i = startIndex; i < allMessages.length; i++) {
    const msg = allMessages[i] as
      | { data?: RealtimeTranslationEvent }
      | undefined;
    if (msg?.data) {
      applyTranslationRealtimeEvent(msg.data, setTranslatedText, setIsLoading);
    }
  }
  return allMessages.length;
}

/**
 * Manages the Inngest SSE realtime stream for background translation.
 *
 * @param params - Target params
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useTranslationRealtimeStream(
  params: UseTranslationRealtimeStreamParams,
) {
  const { activeTranslationId, isLoading, setTranslatedText, setIsLoading } =
    params;
  const lastProcessedIndexRef = useRef(0);
  const apiBaseUrl = useMemo(() => getRealtimeApiBaseUrl(), []);

  const fetchTranslationToken = useCallback(async () => {
    if (!activeTranslationId) throw new Error("No active translation");
    const res = await getTranslationRealtimeToken(activeTranslationId);
    if (!res.ok) throw new Error(res.error.message);
    return res.value;
  }, [activeTranslationId]);

  const { messages, error, connectionStatus } = useRealtime({
    channel: activeTranslationId
      ? translationChannel({ translationId: activeTranslationId })
      : undefined,
    topics: ["stream"] as const,
    token: fetchTranslationToken,
    enabled: Boolean(activeTranslationId && isLoading),
    historyLimit: null,
    pauseOnHidden: false,
    apiBaseUrl,
  });

  const reconcileFromDb = useCallback(async (): Promise<boolean> => {
    if (!activeTranslationId) return false;
    try {
      const res = await getLatestTranslationAction();
      if (!res.ok || !res.value || res.value.id !== activeTranslationId) {
        return false;
      }
      if (res.value.status === "completed") {
        if (res.value.translatedText) {
          setTranslatedText(res.value.translatedText);
        }
        setIsLoading(false);
        return true;
      }
      if (res.value.status === "failed") {
        setIsLoading(false);
        toast.error(res.value.errorMessage || "Translation failed");
        return true;
      }
    } catch {
      // Ignore transient reconciliation error
    }
    return false;
  }, [activeTranslationId, setIsLoading, setTranslatedText]);

  useEffect(() => {
    if (!error || !isLoading) return;
    void reconcileFromDb().then((settled) => {
      if (!settled) {
        setIsLoading(false);
        toast.error(
          error instanceof Error ? error.message : "Translation stream error",
        );
      }
    });
  }, [error, isLoading, reconcileFromDb, setIsLoading]);

  useEffect(() => {
    if (!isLoading || !activeTranslationId) return;
    if (connectionStatus === "open") {
      void reconcileFromDb();
    }
    const timer = setInterval(() => {
      void reconcileFromDb();
    }, 15_000);
    return () => clearInterval(timer);
  }, [isLoading, activeTranslationId, connectionStatus, reconcileFromDb]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset pointer on translationId change
  useEffect(() => {
    lastProcessedIndexRef.current = 0;
  }, [activeTranslationId]);

  useEffect(() => {
    lastProcessedIndexRef.current = processNewRealtimeMessages(
      messages.all,
      lastProcessedIndexRef.current,
      setTranslatedText,
      setIsLoading,
    );
  }, [messages.all, setTranslatedText, setIsLoading]);
}
