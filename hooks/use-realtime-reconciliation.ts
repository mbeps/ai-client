"use client";

import { useEffect } from "react";

const DEFAULT_RECONCILE_INTERVAL_MS = 15_000;

/**
 * Shared realtime DB reconciliation watchdog for Inngest Realtime streams.
 * Runs `reconcileFromDb` immediately when the connection opens, polls at a
 * fixed interval with an in-flight guard while active, and reconciles on
 * stream errors before invoking `onUnsettledError`.
 *
 * @param params - Active state, connection status, error, and callbacks.
 */
export function useRealtimeReconciliation(params: {
  active: boolean;
  entityId: string | null | undefined;
  connectionStatus: string | undefined;
  error: unknown;
  reconcileFromDb: () => Promise<boolean>;
  onUnsettledError: (error: unknown) => void;
  intervalMs?: number;
}): void {
  const {
    active,
    entityId,
    connectionStatus,
    error,
    reconcileFromDb,
    onUnsettledError,
    intervalMs = DEFAULT_RECONCILE_INTERVAL_MS,
  } = params;

  useEffect(() => {
    if (!error || !active) return;
    let cancelled = false;
    void reconcileFromDb().then((settled) => {
      if (cancelled || settled) return;
      onUnsettledError(error);
    });
    return () => {
      cancelled = true;
    };
  }, [error, active, reconcileFromDb, onUnsettledError]);

  useEffect(() => {
    if (!active || !entityId) return;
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
    const timer = setInterval(runCheck, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, entityId, connectionStatus, reconcileFromDb, intervalMs]);
}
