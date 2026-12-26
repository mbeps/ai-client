import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listKnowledgebases } from "@/actions/knowledgebases/list-knowledgebases";
import { useKnowledgebases } from "@/hooks/use-knowledgebases";
import {
  clearHydrationState,
  hydratedResources,
} from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";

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
    clearHydrationState();
    useAppStore.getState().resetEntityState();
  });

  it("hydrates knowledge bases into the entity slice, normalizes description, and allows manual refresh", async () => {
    vi.mocked(listKnowledgebases).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "kb-1",
          name: "KB 1",
          description: null,
          documentCount: 2,
          storageBytes: 100,
          createdAt: new Date(),
          updatedAt: new Date(),
          userId: "u1",
        } as any,
        {
          id: "kb-2",
          name: "KB 2",
          description: "Has description",
          documentCount: 5,
          storageBytes: 200,
          createdAt: new Date(),
          updatedAt: new Date(),
          userId: "u1",
        } as any,
      ],
    } as any);

    const { result } = renderHook(() => useKnowledgebases());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.knowledgebases).toHaveLength(2);
    expect(result.current.normalizedKnowledgebases[0].description).toBeUndefined();
    expect(result.current.normalizedKnowledgebases[1].description).toBe(
      "Has description",
    );
    expect(hydratedResources.has("knowledgebases")).toBe(true);

    // Manual refresh bypasses hydratedResources skip
    vi.mocked(listKnowledgebases).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "kb-1",
          name: "KB 1",
          description: "Updated description",
          documentCount: 3,
          storageBytes: 300,
          createdAt: new Date(),
          updatedAt: new Date(),
          userId: "u1",
        } as any,
      ],
    } as any);

    await act(async () => {
      await result.current.refresh();
    });

    expect(listKnowledgebases).toHaveBeenCalledTimes(2);
    expect(result.current.knowledgebases).toHaveLength(1);
    expect(result.current.normalizedKnowledgebases[0].description).toBe(
      "Updated description",
    );
  });

  it("handles fetch error and ok: false without throwing and settles isLoading", async () => {
    vi.mocked(listKnowledgebases).mockRejectedValueOnce(
      new Error("Fetch failed"),
    );

    const { result, unmount } = renderHook(() => useKnowledgebases());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.knowledgebases).toEqual([]);
    expect(hydratedResources.has("knowledgebases")).toBe(false);
    expect(useAppStore.getState().loadError).toBe(
      "Failed to load knowledgebases",
    );
    unmount();

    vi.mocked(listKnowledgebases).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Failed to list knowledge bases" },
    } as any);

    const { result: result2 } = renderHook(() => useKnowledgebases());

    await waitFor(() => {
      expect(result2.current.isLoading).toBe(false);
    });

    expect(result2.current.knowledgebases).toEqual([]);
    expect(hydratedResources.has("knowledgebases")).toBe(false);
  });

  it("resets hasSettled when enabled toggles from false to true while unhydrated", async () => {
    let resolveLoad!: (val: any) => void;
    vi.mocked(listKnowledgebases).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const { result, rerender } = renderHook(
      ({ enabled }) => useKnowledgebases({ enabled }),
      { initialProps: { enabled: false } },
    );

    expect(result.current.isLoading).toBe(false);

    rerender({ enabled: true });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
    });

    await act(async () => {
      resolveLoad({ ok: true, value: [] });
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    // Toggling false -> true while already hydrated keeps isLoading false immediately
    rerender({ enabled: false });
    rerender({ enabled: true });
    expect(result.current.isLoading).toBe(false);
  });

  it("does not flip isLoading back to true on subsequent refresh and marks hydrated on success", async () => {
    vi.mocked(listKnowledgebases).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "kb-1",
          name: "KB 1",
          description: null,
          documentCount: 1,
          storageBytes: 10,
          createdAt: new Date(),
          updatedAt: new Date(),
          userId: "u1",
        } as any,
      ],
    } as any);

    const { result } = renderHook(() => useKnowledgebases());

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

    expect(result.current.isLoading).toBe(false);

    await act(async () => {
      resolveRefresh({ ok: false, error: { message: "temp error" } });
      await refreshPromise;
    });
    expect(result.current.isLoading).toBe(false);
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

  it("discards stale results when hydration epoch advances and clears store on resetEntityState", async () => {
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
        value: [
          { id: "kb-old", name: "Old", description: null, documentCount: 0 },
        ],
      });
    });
    expect(hook.result.current.knowledgebases).toEqual([]);
    expect(useAppStore.getState().knowledgebases).toEqual([]);
  });

  it("returns isLoading=false immediately when already hydrated", () => {
    hydratedResources.add("knowledgebases");
    useAppStore.setState({
      knowledgebases: [
        {
          id: "kb-cached",
          name: "Cached KB",
          description: null,
          documentCount: 1,
          storageBytes: 5,
          createdAt: new Date(),
          updatedAt: new Date(),
          userId: "u1",
        } as any,
      ],
    });
    const { result } = renderHook(() => useKnowledgebases());
    expect(result.current.isLoading).toBe(false);
    expect(result.current.knowledgebases).toHaveLength(1);
    expect(listKnowledgebases).not.toHaveBeenCalled();
  });
});
