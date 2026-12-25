import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listKnowledgebases } from "@/actions/knowledgebases/list-knowledgebases";
import { useKnowledgebases } from "@/hooks/use-knowledgebases";
import { getLogger } from "@/lib/logger";

vi.mock("@/actions/knowledgebases/list-knowledgebases", () => ({
  listKnowledgebases: vi.fn(),
}));

const mockLogError = vi.hoisted(() => vi.fn());

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    error: mockLogError,
  }),
}));

describe("useKnowledgebases hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fetches knowledge bases on mount, normalizes description, and allows manual refresh", async () => {
    vi.mocked(listKnowledgebases).mockResolvedValueOnce({
      ok: true,
      value: [
        { id: "kb-1", name: "KB 1", description: null, documentCount: 2, createdAt: new Date(), updatedAt: new Date(), userId: "u1" } as any,
        { id: "kb-2", name: "KB 2", description: "Has description", documentCount: 5, createdAt: new Date(), updatedAt: new Date(), userId: "u1" } as any,
      ],
    } as any);

    const { result } = renderHook(() => useKnowledgebases());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.knowledgebases).toHaveLength(2);
    expect(result.current.normalizedKnowledgebases[0].description).toBeUndefined();
    expect(result.current.normalizedKnowledgebases[1].description).toBe("Has description");

    // Manual refresh
    vi.mocked(listKnowledgebases).mockResolvedValueOnce({
      ok: true,
      value: [
        { id: "kb-1", name: "KB 1", description: "Updated description", documentCount: 3, createdAt: new Date(), updatedAt: new Date(), userId: "u1" } as any,
      ],
    } as any);

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.knowledgebases).toHaveLength(1);
    expect(result.current.normalizedKnowledgebases[0].description).toBe("Updated description");
  });

  it("handles fetch error gracefully and logs with log.error", async () => {
    const errorObj = new Error("Fetch failed");
    vi.mocked(listKnowledgebases).mockRejectedValueOnce(errorObj);

    const { result } = renderHook(() => useKnowledgebases());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.knowledgebases).toEqual([]);
    expect(mockLogError).toHaveBeenCalledWith(
      "[useKnowledgebases] Failed to load knowledgebases",
      { error: errorObj },
    );
  });

  it("logs error when listKnowledgebases returns ok: false", async () => {
    vi.mocked(listKnowledgebases).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Failed to list knowledge bases" },
    } as any);

    const { result } = renderHook(() => useKnowledgebases());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.knowledgebases).toEqual([]);
    expect(mockLogError).toHaveBeenCalledWith(
      "[useKnowledgebases] Failed to load knowledgebases",
      { error: { code: "INTERNAL", message: "Failed to list knowledge bases" } },
    );
    expect(getLogger).toBeDefined();
  });

  it("does not flip isLoading back to true on subsequent refresh and ignores unmount", async () => {
    vi.mocked(listKnowledgebases).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "kb-1",
          name: "KB 1",
          description: null,
          documentCount: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
          userId: "u1",
        } as any,
      ],
    } as any);

    const { result, unmount } = renderHook(() => useKnowledgebases());
    expect(result.current.isLoading).toBe(true);

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    let resolveRefresh!: (val: any) => void;
    vi.mocked(listKnowledgebases).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    let refreshPromise!: Promise<void>;
    act(() => {
      refreshPromise = result.current.refresh();
    });

    // Must remain false during refresh after initial load
    expect(result.current.isLoading).toBe(false);

    unmount();
    await act(async () => {
      resolveRefresh({ ok: true, value: [] });
      await refreshPromise;
    });
  });

  it("skips initial fetch when enabled is false and deduplicates concurrent mounts", async () => {
    const { result } = renderHook(() => useKnowledgebases({ enabled: false }));
    expect(result.current.isLoading).toBe(false);
    expect(listKnowledgebases).not.toHaveBeenCalled();

    let resolveShared!: (val: any) => void;
    vi.mocked(listKnowledgebases).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveShared = resolve;
        }),
    );

    const h1 = renderHook(() => useKnowledgebases());
    const h2 = renderHook(() => useKnowledgebases());

    expect(listKnowledgebases).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveShared({ ok: true, value: [] });
    });

    await waitFor(() => {
      expect(h1.result.current.isLoading).toBe(false);
      expect(h2.result.current.isLoading).toBe(false);
    });
  });

  it("discards stale results and clears in-flight cache when hydration epoch advances", async () => {
    const { clearHydrationState } = await import(
      "@/lib/store/hydrated-resources"
    );
    const { clearKnowledgebasesInFlightCache } = await import(
      "@/hooks/use-knowledgebases"
    );

    let resolveStaleOk!: (val: any) => void;
    vi.mocked(listKnowledgebases).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStaleOk = resolve;
        }),
    );

    const hook = renderHook(() => useKnowledgebases());
    clearHydrationState();
    await act(async () => {
      resolveStaleOk({
        ok: true,
        value: [{ id: "kb-old", name: "Old", description: null, documentCount: 0 }],
      });
    });
    expect(hook.result.current.knowledgebases).toEqual([]);

    // Epoch mismatch on catch path
    let rejectStale!: (err: Error) => void;
    vi.mocked(listKnowledgebases).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectStale = reject;
        }),
    );
    const hook2 = renderHook(() => useKnowledgebases());
    clearHydrationState();
    await act(async () => {
      rejectStale(new Error("stale err"));
    });
    expect(hook2.result.current.knowledgebases).toEqual([]);

    // Explicit clear resets in-flight promise
    clearKnowledgebasesInFlightCache();
  });
});

