import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useJobsPolling } from "@/components/jobs/use-jobs-polling";

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
}

describe("useJobsPolling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibilityState("visible");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("calls loadJobs on mount and skips overlapping interval ticks while in flight", async () => {
    let resolveFirst!: () => void;
    const loadJobs = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    renderHook(() => useJobsPolling(loadJobs, true));
    expect(loadJobs).toHaveBeenCalledTimes(1);
    expect(loadJobs).toHaveBeenCalledWith(false);

    // Advance past two 5s intervals while first call is still pending
    await act(async () => {
      vi.advanceTimersByTime(5000);
      vi.advanceTimersByTime(5000);
    });
    expect(loadJobs).toHaveBeenCalledTimes(1);

    // Resolve first call and allow finally() microtask to run
    await act(async () => {
      resolveFirst();
      await Promise.resolve();
    });

    // Next 5s tick should now fire
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(loadJobs).toHaveBeenCalledTimes(2);
  });

  it("pauses polling when tab is hidden and refreshes when tab becomes visible", async () => {
    const loadJobs = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useJobsPolling(loadJobs, true));
    expect(loadJobs).toHaveBeenCalledTimes(1);

    // Hide tab
    await act(async () => {
      setVisibilityState("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(10000);
    });
    expect(loadJobs).toHaveBeenCalledTimes(1);

    // Show tab -> triggers immediate poll
    await act(async () => {
      setVisibilityState("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(loadJobs).toHaveBeenCalledTimes(2);
  });

  it("does not poll on interval or visibility change when autoRefresh is false and cleans up on unmount", async () => {
    const loadJobs = vi.fn().mockResolvedValue(undefined);
    const { unmount } = renderHook(() => useJobsPolling(loadJobs, false));
    expect(loadJobs).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(15000);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(loadJobs).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(loadJobs).toHaveBeenCalledTimes(1);
  });
});
