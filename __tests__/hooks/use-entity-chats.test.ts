import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockListChats, mockLoadChats, mockStoreState } = vi.hoisted(() => ({
  mockListChats: vi.fn(),
  mockLoadChats: vi.fn(),
  mockStoreState: {
    chats: {} as Record<
      string,
      { id: string; title: string; projectId?: string | null; updatedAt: Date }
    >,
  },
}));

vi.mock("@/actions/chats/list-chats", () => ({
  listChats: mockListChats,
}));

vi.mock("@/lib/store/use-app-store", () => {
  const useAppStore = (selector: (s: unknown) => unknown) =>
    selector({ chats: mockStoreState.chats, loadChats: mockLoadChats });
  useAppStore.getState = () => ({
    chats: mockStoreState.chats,
    loadChats: mockLoadChats,
  });
  return { useAppStore };
});

import { useEntityChats } from "@/hooks/chat/use-entity-chats";
import { clearHydrationState } from "@/lib/store/hydrated-resources";

describe("useEntityChats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState.chats = {};
  });

  it("loads chats when store is empty and filters/sorts matches", async () => {
    mockListChats.mockResolvedValue({
      ok: true,
      value: [{ id: "c1", title: "Alpha" }],
    });

    const { result } = renderHook(() =>
      useEntityChats((c) => c.projectId === "p1", "alpha"),
    );

    await waitFor(() => {
      expect(mockLoadChats).toHaveBeenCalledWith(
        [{ id: "c1", title: "Alpha" }],
        [],
      );
    });
    expect(result.current).toEqual([]);
  });

  it("ignores stale response when hydration epoch advances mid-flight", async () => {
    let resolveList!: (val: unknown) => void;
    mockListChats.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        }),
    );

    renderHook(() => useEntityChats(() => true, ""));
    clearHydrationState();

    await act(async () => {
      resolveList({ ok: true, value: [{ id: "stale" }] });
      await Promise.resolve();
    });

    expect(mockLoadChats).not.toHaveBeenCalled();
  });

  it("ignores response after unmount and swallows fetch errors", async () => {
    let resolveList!: (val: unknown) => void;
    mockListChats.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        }),
    );

    const { unmount } = renderHook(() => useEntityChats(() => true, ""));
    unmount();

    await act(async () => {
      resolveList({ ok: true, value: [{ id: "after-unmount" }] });
      await Promise.resolve();
    });
    expect(mockLoadChats).not.toHaveBeenCalled();

    mockListChats.mockRejectedValueOnce(new Error("network down"));
    renderHook(() => useEntityChats(() => true, ""));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockLoadChats).not.toHaveBeenCalled();

    mockListChats.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "boom" },
    });
    renderHook(() => useEntityChats(() => true, ""));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockLoadChats).not.toHaveBeenCalled();
  });

  it("skips fetching when store already has chats and filters by predicate + query", () => {
    mockStoreState.chats = {
      c1: {
        id: "c1",
        title: "First Alpha",
        projectId: "p1",
        updatedAt: new Date("2026-01-01T00:00:00Z"),
      },
      c2: {
        id: "c2",
        title: "Second Alpha",
        projectId: "p1",
        updatedAt: new Date("2026-01-02T00:00:00Z"),
      },
      c3: {
        id: "c3",
        title: "Other Project",
        projectId: "p2",
        updatedAt: new Date("2026-01-03T00:00:00Z"),
      },
    };

    const { result } = renderHook(() =>
      useEntityChats((c) => c.projectId === "p1", "alpha"),
    );

    expect(mockListChats).not.toHaveBeenCalled();
    expect(result.current.map((c) => c.id)).toEqual(["c2", "c1"]);
  });
});
