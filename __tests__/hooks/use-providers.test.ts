import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listProviders } from "@/actions/providers/list-providers";
import { useProviders } from "@/hooks/use-providers";
import { fetchProviderRegistryWithCache } from "@/lib/providers/fetch-provider-registry-with-cache";
import { getProviderRegistryCachedData } from "@/lib/providers/get-provider-registry-cached-data";
import { invalidateProviderCache } from "@/lib/providers/invalidate-provider-cache";
import { isProviderRegistryCacheFresh } from "@/lib/providers/is-provider-registry-cache-fresh";
import { providerRegistryCacheStore } from "@/lib/providers/registry-cache-store";
import { subscribeProviderRegistryCache } from "@/lib/providers/subscribe-provider-registry-cache";

vi.mock("@/actions/providers/list-providers", () => ({
  listProviders: vi.fn().mockResolvedValue({
    ok: true,
    value: [
      { id: "prov-1", name: "OpenAI", isEnabled: true },
      { id: "prov-2", name: "Anthropic", isEnabled: false },
    ],
  }),
}));

vi.mock("@/lib/providers/fetch-provider-registry-with-cache", () => ({
  fetchProviderRegistryWithCache: vi.fn(),
}));
vi.mock("@/lib/providers/get-provider-registry-cached-data", () => ({
  getProviderRegistryCachedData: vi.fn(),
}));
vi.mock("@/lib/providers/invalidate-provider-cache", () => ({
  invalidateProviderCache: vi.fn(),
}));
vi.mock("@/lib/providers/is-provider-registry-cache-fresh", () => ({
  isProviderRegistryCacheFresh: vi.fn(),
}));
vi.mock("@/lib/providers/subscribe-provider-registry-cache", () => ({
  subscribeProviderRegistryCache: vi.fn(),
}));

describe("useProviders hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hydrates providers list from fresh cache without re-fetching", async () => {
    const mockData = [
      { id: "prov-1", name: "OpenAI", isEnabled: true },
      { id: "prov-2", name: "Anthropic", isEnabled: false },
    ];
    vi.mocked(getProviderRegistryCachedData).mockReturnValue(mockData);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    const { result } = renderHook(() => useProviders());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.providers).toHaveLength(2);
    expect(result.current.isStale).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("loads providers when cache is empty and handles subscription updates", async () => {
    let subscriberCb: (() => void) | undefined;
    vi.mocked(getProviderRegistryCachedData).mockReturnValueOnce(null).mockReturnValue([
      { id: "prov-1", name: "OpenAI", isEnabled: true },
    ]);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockImplementation((_key, cb) => {
      subscriberCb = cb;
      return () => {};
    });
    vi.mocked(fetchProviderRegistryWithCache).mockResolvedValue([
      { id: "prov-1", name: "OpenAI", isEnabled: true },
    ]);

    const { result } = renderHook(() => useProviders());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.providers).toHaveLength(1);
    expect(result.current.isStale).toBe(true);

    // Trigger cache subscription callback
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([
      { id: "prov-1", name: "OpenAI", isEnabled: true },
      { id: "prov-3", name: "Groq", isEnabled: true },
    ]);
    act(() => {
      subscriberCb?.();
    });

    expect(result.current.providers).toHaveLength(2);

    // Trigger cache subscription callback with null cached (cache invalidation)
    vi.mocked(getProviderRegistryCachedData).mockReturnValue(null);
    await act(async () => {
      subscriberCb?.();
    });
    expect(fetchProviderRegistryWithCache).toHaveBeenCalledWith(
      "providers",
      expect.any(Function),
      { force: false },
    );
  });

  it("handles refresh with force: true and calls invalidate", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([]);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});
    vi.mocked(fetchProviderRegistryWithCache).mockResolvedValue([
      { id: "prov-1", name: "OpenAI", isEnabled: true },
    ]);

    const { result } = renderHook(() => useProviders());

    await act(async () => {
      await result.current.refresh();
    });

    expect(fetchProviderRegistryWithCache).toHaveBeenCalledWith(
      "providers",
      expect.any(Function),
      { force: true },
    );

    // Test passing fetcher function to listProviders
    const fetcher = vi.mocked(fetchProviderRegistryWithCache).mock.calls[0][1];
    await fetcher();
    expect(listProviders).toHaveBeenCalled();

    // Invalidate
    result.current.invalidate();
    expect(invalidateProviderCache).toHaveBeenCalled();
  });

  it("handles error retry loop with Error instance", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([]);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});
    vi.mocked(fetchProviderRegistryWithCache)
      .mockRejectedValueOnce(new Error("Network fail 1"))
      .mockRejectedValueOnce(new Error("Network fail 2"));

    const { result } = renderHook(() => useProviders());

    await waitFor(() => {
      expect(result.current.error).toBe("Network fail 2");
    });
    expect(result.current.isLoading).toBe(false);
    expect(fetchProviderRegistryWithCache).toHaveBeenCalledTimes(2);
  });

  it("handles error retry loop with non-Error throw", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([]);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});
    vi.mocked(fetchProviderRegistryWithCache)
      .mockRejectedValueOnce("Unknown error")
      .mockRejectedValueOnce("Unknown error");

    const { result } = renderHook(() => useProviders());

    await waitFor(() => {
      expect(result.current.error).toBe("Failed to load providers");
    });
    expect(result.current.isLoading).toBe(false);
  });

  it("falls back to an empty cached-length when the providers cache is undefined", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue(undefined);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});
    vi.mocked(fetchProviderRegistryWithCache).mockResolvedValue([
      { id: "prov-1", name: "OpenAI", isEnabled: true },
    ]);

    const { result } = renderHook(() => useProviders());

    // undefined?.length ?? 0 → 0 → hasCached false → fetches even though
    // the cache is reported fresh.
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(fetchProviderRegistryWithCache).toHaveBeenCalledWith(
      "providers",
      expect.any(Function),
      { force: false },
    );
    expect(result.current.providers).toHaveLength(1);
  });

  it("invokes listProviders factory callback passed to fetchProviderRegistryWithCache and checks ok and error branches", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue(null);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    let capturedFetcher: (() => Promise<any>) | undefined;
    vi.mocked(fetchProviderRegistryWithCache).mockImplementation(
      async (_key: string, fetcher: any) => {
        capturedFetcher = fetcher;
        return fetcher();
      },
    );

    vi.mocked(listProviders).mockResolvedValueOnce({
      ok: true,
      value: [{ id: "prov-success" } as any],
    });

    const { result } = renderHook(() => useProviders());
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.providers).toEqual([{ id: "prov-success" }]);

    // Now test when fetcher callback gets ok: false
    vi.mocked(listProviders).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "DB query failed" },
    } as any);

    await expect(capturedFetcher!()).rejects.toThrow("DB query failed");
  });

  it("treats cached empty array [] with fresh cache as hydrated (no fetch, isLoading=false)", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([]);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    const { result } = renderHook(() => useProviders());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.providers).toEqual([]);
    expect(fetchProviderRegistryWithCache).not.toHaveBeenCalled();
  });

  it("discards in-flight resolution and rejection when cache generation increments mid-flight (sign-out)", async () => {
    providerRegistryCacheStore.cache.providers.generation = 0;
    vi.mocked(getProviderRegistryCachedData).mockReturnValue(null);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    let resolveFetch!: (val: unknown[]) => void;
    vi.mocked(fetchProviderRegistryWithCache).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { result } = renderHook(() => useProviders());

    await waitFor(() => {
      expect(fetchProviderRegistryWithCache).toHaveBeenCalledTimes(1);
    });

    // Simulate silent sign-out invalidation bumping generation
    providerRegistryCacheStore.cache.providers.generation += 1;

    await act(async () => {
      resolveFetch([{ id: "stale-prov", name: "Stale" }]);
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(result.current.providers).toEqual([]);

    // Also verify rejection after generation bump is discarded without error/retry
    let rejectFetch!: (err: Error) => void;
    vi.mocked(fetchProviderRegistryWithCache).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFetch = reject;
        }),
    );

    const { result: result2 } = renderHook(() => useProviders());
    await waitFor(() => {
      expect(fetchProviderRegistryWithCache).toHaveBeenCalledTimes(2);
    });

    providerRegistryCacheStore.cache.providers.generation += 1;
    await act(async () => {
      rejectFetch(new Error("Stale error"));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(result2.current.error).toBeNull();
    expect(fetchProviderRegistryWithCache).toHaveBeenCalledTimes(2);
  });

  it("discards response when unmounted mid-flight", async () => {
    providerRegistryCacheStore.cache.providers.generation = 0;
    vi.mocked(getProviderRegistryCachedData).mockReturnValue(null);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    let resolveFetch!: (val: unknown[]) => void;
    vi.mocked(fetchProviderRegistryWithCache).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { unmount } = renderHook(() => useProviders());
    await waitFor(() => {
      expect(fetchProviderRegistryWithCache).toHaveBeenCalledTimes(1);
    });

    unmount();
    await act(async () => {
      resolveFetch([{ id: "p-unmount" }]);
      await new Promise((r) => setTimeout(r, 20));
    });
  });
});

