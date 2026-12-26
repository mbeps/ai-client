"use client";

import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { getLatestTranslationAction } from "@/actions/workflows/get-latest-translation";
import { getTranslationRealtimeToken } from "@/actions/workflows/get-translation-realtime-token";
import { applyTranslationRealtimeEvent } from "@/components/workflows/translation/translation-helpers";
import { useInngestRealtimeMessages } from "@/hooks/use-inngest-realtime-messages";
import { translationChannel } from "@/lib/inngest/translation-channel";
import type { RealtimeTranslationEvent } from "@/types/components/workflows/translation/translation-helpers";
import type { UseTranslationRealtimeStreamParams } from "@/types/components/workflows/translation/use-translation-realtime-stream";

const TRANSLATION_TOPICS = ["stream"] as const;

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
  const currentTranslationIdRef = useRef(activeTranslationId);
  currentTranslationIdRef.current = activeTranslationId;

  const fetchTranslationToken = useCallback(async () => {
    if (!activeTranslationId) throw new Error("No active translation");
    const res = await getTranslationRealtimeToken(activeTranslationId);
    if (!res.ok) throw new Error(res.error.message);
    return res.value;
  }, [activeTranslationId]);

  const handleStreamEvent = useCallback(
    (event: RealtimeTranslationEvent) => {
      applyTranslationRealtimeEvent(event, setTranslatedText, setIsLoading);
    },
    [setTranslatedText, setIsLoading],
  );

  const { error, connectionStatus } = useInngestRealtimeMessages<
    RealtimeTranslationEvent,
    ReturnType<typeof translationChannel>,
    typeof TRANSLATION_TOPICS
  >({
    channelKey: activeTranslationId ?? "",
    channel: activeTranslationId
      ? translationChannel({ translationId: activeTranslationId })
      : undefined,
    topics: TRANSLATION_TOPICS,
    token: fetchTranslationToken,
    enabled: Boolean(activeTranslationId && isLoading),
    onEvent: handleStreamEvent,
  });

  const reconcileFromDb = useCallback(async (): Promise<boolean> => {
    if (!activeTranslationId) return false;
    try {
      const res = await getLatestTranslationAction();
      if (currentTranslationIdRef.current !== activeTranslationId) {
        return true;
      }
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
    let cancelled = false;
    void reconcileFromDb().then((settled) => {
      if (cancelled) return;
      if (!settled) {
        setIsLoading(false);
        toast.error(
          error instanceof Error ? error.message : "Translation stream error",
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [error, isLoading, reconcileFromDb, setIsLoading]);

  useEffect(() => {
    if (!isLoading || !activeTranslationId) return;
    let cancelled = false;
    let inFlight = false;

    const runCheck = () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      void reconcileFromDb().finally(() => {
        inFlight = false;
      });
    };

    if (connectionStatus === "open") {
      runCheck();
    }
    const timer = setInterval(runCheck, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isLoading, activeTranslationId, connectionStatus, reconcileFromDb]);
}
