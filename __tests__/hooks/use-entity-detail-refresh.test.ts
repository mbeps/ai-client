import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEntityDetailRefresh } from "@/hooks/use-entity-detail-refresh";
import { inFlightHydrations } from "@/lib/store/hydrated-resources";

describe("useEntityDetailRefresh", () => {
  beforeEach(() => {
    inFlightHydrations.clear();
  });

  it("returns false immediately without refreshing when hasEntity is true", () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useEntityDetailRefresh({
        id: "id-1",
        hasEntity: true,
        isHydrating: false,
        refresh,
      }),
    );

    expect(result.current).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("waits while hydrating, then triggers one refresh for missing entity and settles", async () => {
    let resolveRefresh!: () => void;
    const refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    const { result, rerender } = renderHook(
      ({ isHydrating }: { isHydrating: boolean }) =>
        useEntityDetailRefresh({
          id: "id-1",
          hasEntity: false,
          isHydrating,
          refresh,
        }),
      { initialProps: { isHydrating: true } },
    );

    expect(result.current).toBe(true);
    expect(refresh).not.toHaveBeenCalled();

    rerender({ isHydrating: false });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(true);

    await act(async () => {
      resolveRefresh();
    });

    await waitFor(() => {
      expect(result.current).toBe(false);
    });
  });

  it("triggers a fresh refresh when navigating from unseen ID A to unseen ID B", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);

    const { result, rerender } = renderHook(
      ({ id }: { id: string }) =>
        useEntityDetailRefresh({
          id,
          hasEntity: false,
          isHydrating: false,
          refresh,
        }),
      { initialProps: { id: "id-a" } },
    );

    await waitFor(() => {
      expect(result.current).toBe(false);
    });
    expect(refresh).toHaveBeenCalledTimes(1);

    rerender({ id: "id-b" });

    await waitFor(() => {
      expect(result.current).toBe(false);
    });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("awaits inFlightHydrations for resourceKey without calling refresh", async () => {
    let resolveInFlight!: (v: boolean) => void;
    inFlightHydrations.set(
      "skills",
      new Promise<boolean>((resolve) => {
        resolveInFlight = resolve;
      }),
    );
    const refresh = vi.fn().mockResolvedValue(undefined);

    const { result } = renderHook(() =>
      useEntityDetailRefresh({
        id: "skill-1",
        hasEntity: false,
        isHydrating: false,
        refresh,
        resourceKey: "skills",
      }),
    );

    expect(result.current).toBe(true);
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      resolveInFlight(true);
    });

    await waitFor(() => {
      expect(result.current).toBe(false);
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("still settles to false when refresh rejects", async () => {
    const refresh = vi.fn().mockRejectedValue(new Error("Network error"));

    const { result } = renderHook(() =>
      useEntityDetailRefresh({
        id: "id-err",
        hasEntity: false,
        isHydrating: false,
        refresh,
      }),
    );

    await waitFor(() => {
      expect(result.current).toBe(false);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("ignores stale settlement on unmount or id change mid-flight", async () => {
    let resolveFirst!: () => void;
    let resolveSecond!: () => void;
    const refresh = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const { result, rerender, unmount } = renderHook(
      ({ id }: { id: string }) =>
        useEntityDetailRefresh({
          id,
          hasEntity: false,
          isHydrating: false,
          refresh,
        }),
      { initialProps: { id: "id-a" } },
    );

    rerender({ id: "id-b" });

    await act(async () => {
      resolveFirst();
    });
    expect(result.current).toBe(true);

    unmount();

    await act(async () => {
      resolveSecond();
    });
  });
});
