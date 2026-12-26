import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRealtimeReconciliation } from "@/hooks/use-realtime-reconciliation";

describe("useRealtimeReconciliation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reconciles immediately on open connection and polls on interval with in-flight guard", async () => {
    let resolveFirst!: (val: boolean) => void;
    const reconcileFromDb = vi.fn().mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const onUnsettledError = vi.fn();

    renderHook(() =>
      useRealtimeReconciliation({
        active: true,
        entityId: "run-1",
        connectionStatus: "open",
        error: null,
        reconcileFromDb,
        onUnsettledError,
      }),
    );

    expect(reconcileFromDb).toHaveBeenCalledTimes(1);

    // Trigger interval while first check is still in flight -> skipped by guard
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(reconcileFromDb).toHaveBeenCalledTimes(1);

    // Resolve first check, next interval triggers second check
    await act(async () => {
      resolveFirst(false);
    });
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(reconcileFromDb).toHaveBeenCalledTimes(2);
    expect(onUnsettledError).not.toHaveBeenCalled();
  });

  it("does not start watchdog when inactive or missing entityId", () => {
    const reconcileFromDb = vi.fn().mockResolvedValue(false);
    const onUnsettledError = vi.fn();

    const { rerender } = renderHook(
      (props: { active: boolean; entityId: string | null }) =>
        useRealtimeReconciliation({
          ...props,
          connectionStatus: "open",
          error: null,
          reconcileFromDb,
          onUnsettledError,
        }),
      { initialProps: { active: false, entityId: "run-1" } },
    );

    expect(reconcileFromDb).not.toHaveBeenCalled();
    rerender({ active: true, entityId: null });
    expect(reconcileFromDb).not.toHaveBeenCalled();
  });

  it("calls onUnsettledError when error occurs and DB reconciliation is unsettled", async () => {
    const streamErr = new Error("Connection lost");
    const reconcileFromDb = vi.fn().mockResolvedValue(false);
    const onUnsettledError = vi.fn();

    renderHook(() =>
      useRealtimeReconciliation({
        active: true,
        entityId: "run-1",
        connectionStatus: "closed",
        error: streamErr,
        reconcileFromDb,
        onUnsettledError,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(reconcileFromDb).toHaveBeenCalledTimes(1);
    expect(onUnsettledError).toHaveBeenCalledWith(streamErr);
  });

  it("skips onUnsettledError when DB reconciliation settles or unmounts before resolve", async () => {
    const onUnsettledError = vi.fn();
    let resolveCheck!: (val: boolean) => void;
    const reconcileFromDb = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(true))
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveCheck = resolve;
          }),
      );

    const { unmount } = renderHook(() =>
      useRealtimeReconciliation({
        active: true,
        entityId: "run-1",
        connectionStatus: "closed",
        error: new Error("err"),
        reconcileFromDb,
        onUnsettledError,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(onUnsettledError).not.toHaveBeenCalled();

    const hook2 = renderHook(() =>
      useRealtimeReconciliation({
        active: true,
        entityId: "run-2",
        connectionStatus: "closed",
        error: new Error("err2"),
        reconcileFromDb,
        onUnsettledError,
      }),
    );
    hook2.unmount();
    await act(async () => {
      resolveCheck(false);
      await Promise.resolve();
    });
    expect(onUnsettledError).not.toHaveBeenCalled();
    unmount();
  });
});
