"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Handles automatic polling and browser visibility pausing for the jobs dashboard.
 *
 * @param loadJobs - The load jobs parameter.
 * @param autoRefresh - The auto refresh parameter.
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useJobsPolling(
  loadJobs: (isManual: boolean) => Promise<void>,
  autoRefresh: boolean,
) {
  const isVisibleRef = useRef<boolean>(true);
  const inFlightRef = useRef<boolean>(false);

  const pollJobs = useCallback(() => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    void Promise.resolve(loadJobs(false)).finally(() => {
      inFlightRef.current = false;
    });
  }, [loadJobs]);

  // Initial fetch on mount
  useEffect(() => {
    pollJobs();
  }, [pollJobs]);

  // Tab visibility listener: pause polling when tab is hidden, refresh immediately when visible
  useEffect(() => {
    const handleVisibilityChange = () => {
      const isVisible =
        typeof document !== "undefined" &&
        document.visibilityState === "visible";
      isVisibleRef.current = isVisible;

      if (isVisible && autoRefresh) {
        pollJobs();
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          handleVisibilityChange,
        );
      }
    };
  }, [autoRefresh, pollJobs]);

  // Polling interval: runs every 5 seconds only when auto-refresh is active and tab is visible
  useEffect(() => {
    if (!autoRefresh) return;

    const intervalId = setInterval(() => {
      if (
        isVisibleRef.current &&
        typeof document !== "undefined" &&
        document.visibilityState === "visible"
      ) {
        pollJobs();
      }
    }, 5000);

    return () => clearInterval(intervalId);
  }, [autoRefresh, pollJobs]);
}
