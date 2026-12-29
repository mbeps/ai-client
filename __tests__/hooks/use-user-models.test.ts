import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "@/config/routes";
import { filterUserModelOptions, useUserModels } from "@/hooks/use-user-models";
import { AppException } from "@/lib/error/app-exception";
import { fetchProviderRegistryWithCache } from "@/lib/providers/fetch-provider-registry-with-cache";
import { getProviderRegistryCachedData } from "@/lib/providers/get-provider-registry-cached-data";
import { isProviderRegistryCacheFresh } from "@/lib/providers/is-provider-registry-cache-fresh";
import { providerRegistryCacheStore } from "@/lib/providers/registry-cache-store";
import { subscribeProviderRegistryCache } from "@/lib/providers/subscribe-provider-registry-cache";
import { modelListResponseSchema } from "@/schemas/providers/provider-registry";

vi.mock("@/lib/providers/fetch-provider-registry-with-cache", () => ({
  fetchProviderRegistryWithCache: vi.fn(),
}));
vi.mock("@/lib/providers/get-provider-registry-cached-data", () => ({
  getProviderRegistryCachedData: vi.fn(),
}));
vi.mock("@/lib/providers/is-provider-registry-cache-fresh", () => ({
  isProviderRegistryCacheFresh: vi.fn(),
}));
vi.mock("@/lib/providers/subscribe-provider-registry-cache", () => ({
  subscribeProviderRegistryCache: vi.fn(),
}));

describe("useUserModels hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("filters and sorts models across user providers with 'chat' type", async () => {
    const mockModels = [
      {
        id: "m-2",
        modelId: "gpt-3.5-turbo",
        label: "GPT-3.5",
        modelType: "chat",
        isEnabled: true,
        providerId: "prov-1",
        providerName: "OpenAI",
        providerIsEnabled: true,
        contextWindow: 4096,
        embeddingDimensions: null,
        capTools: true,
        capVision: false,
        capReasoning: false,
        capStructuredOutput: true,
      },
      {
        id: "m-1",
        modelId: "claude-3-opus",
        label: "Claude 3 Opus",
        modelType: "both",
        isEnabled: true,
        providerId: "prov-2",
        providerName: "Anthropic",
        providerIsEnabled: true,
        contextWindow: 200000,
        embeddingDimensions: null,
        capTools: true,
        capVision: true,
        capReasoning: true,
        capStructuredOutput: true,
      },
      {
        id: "m-3",
        modelId: "text-embedding-3-small",
        label: "Embedding Small",
        modelType: "embedding",
        isEnabled: true,
        providerId: "prov-1",
        providerName: "OpenAI",
        providerIsEnabled: true,
        contextWindow: 8192,
        embeddingDimensions: 1536,
        capTools: false,
        capVision: false,
        capReasoning: false,
        capStructuredOutput: false,
      },
      {
        id: "m-4",
        modelId: "disabled-model",
        label: "Disabled Model",
        modelType: "chat",
        isEnabled: false,
        providerId: "prov-1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
      {
        id: "m-5",
        modelId: "disabled-provider-model",
        label: "Disabled Provider Model",
        modelType: "chat",
        isEnabled: true,
        providerId: "prov-3",
        providerName: "Groq",
        providerIsEnabled: false,
      },
      {
        id: "m-6",
        modelId: "gpt-4o",
        label: "GPT-4o",
        modelType: "chat",
        isEnabled: true,
        providerId: "prov-1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
    ];

    vi.mocked(getProviderRegistryCachedData).mockReturnValue(mockModels);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    const { result } = renderHook(() => useUserModels());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    // Anthropic first, then OpenAI (GPT-3.5 before GPT-4o)
    expect(result.current.models).toHaveLength(3);
    expect(result.current.models[0].providerName).toBe("Anthropic");
    expect(result.current.models[0].label).toBe("Claude 3 Opus");
    expect(result.current.models[1].providerName).toBe("OpenAI");
    expect(result.current.models[1].label).toBe("GPT-3.5");
    expect(result.current.models[2].label).toBe("GPT-4o");
    expect(result.current.rawModels).toEqual(mockModels);
    expect(result.current.isStale).toBe(false);
  });

  it("filters with 'embedding' and 'both' types and handles unknown modelType fallback", async () => {
    const mockModels = [
      {
        id: "m-1",
        modelId: "text-emb",
        label: "Embedding 1",
        modelType: "embedding",
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
      {
        id: "m-2",
        modelId: "both-model",
        label: "Both 1",
        modelType: "both",
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
      {
        id: "m-3",
        modelId: "unknown-type-model",
        label: "Unknown Type",
        modelType: "custom-unknown" as any,
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
    ];

    vi.mocked(getProviderRegistryCachedData).mockReturnValue(mockModels);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    const { result: embeddingResult } = renderHook(() => useUserModels("embedding"));
    expect(embeddingResult.current.models).toHaveLength(2); // embedding and both

    const { result: bothResult } = renderHook(() => useUserModels("both"));
    expect(bothResult.current.models).toHaveLength(1); // both only
    expect(bothResult.current.models[0].modelType).toBe("both");
  });

  // The unknown "custom-unknown" modelType never reaches the map: the
  // `typeSet.has(model.modelType)` filter runs first and rejects it, so
  // toUserModelType's `?? "chat"` fallback is unreachable through this hook.
  // These assertions pin that filtering contract down explicitly.
  it("drops models with an unrecognised modelType before normalisation", async () => {
    const mockModels = [
      {
        id: "m-unknown",
        modelId: "mystery",
        label: "Mystery",
        modelType: "custom-unknown" as never,
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
      {
        id: "m-chat",
        modelId: "gpt-4o",
        label: "GPT-4o",
        modelType: "chat",
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
    ];

    vi.mocked(getProviderRegistryCachedData).mockReturnValue(mockModels as never);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    const { result } = renderHook(() => useUserModels("chat"));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    // rawModels keeps the unnormalised value...
    expect(result.current.rawModels).toHaveLength(2);
    // ...but the unknown type is filtered out of the surfaced options, so every
    // surfaced modelType is one of the three valid values.
    expect(result.current.models.map((m) => m.id)).toEqual(["m-chat"]);
    for (const model of result.current.models) {
      expect(["chat", "embedding", "both"]).toContain(model.modelType);
    }

    // The "both" filter is the strictest: an unknown type is dropped there too.
    const { result: bothResult } = renderHook(() => useUserModels("both"));
    expect(bothResult.current.models).toEqual([]);
  });

  it("handles empty cache, fetches models, subscribes to updates, and refreshes", async () => {
    let subscriberCb: (() => void) | undefined;
    const initialFetched = [
      {
        userId: "actor-1",
        createdAt: new Date("2026-01-01T12:00:00Z"),
        updatedAt: new Date("2026-01-01T12:00:00Z"),
        reasoningEffortFormat: "none",
        modelOptions: null,
        isManuallyAdded: false,
        contextWindow: 4096,
        embeddingDimensions: null,
        capTools: false,
        capVision: false,
        capReasoning: false,
        capStructuredOutput: false,
        id: "m-1",
        modelId: "gpt-4o",
        label: "GPT-4o",
        modelType: "chat",
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
    ];

    vi.mocked(getProviderRegistryCachedData).mockReturnValueOnce(null).mockReturnValue(initialFetched);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockImplementation((_key, cb) => {
      subscriberCb = cb;
      return () => {};
    });
    vi.mocked(fetchProviderRegistryWithCache).mockResolvedValue(initialFetched);

    const { result } = renderHook(() => useUserModels("chat"));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.models).toHaveLength(1);

    // Test fetcher passed to fetchProviderRegistryWithCache
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(initialFetched), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const fetcher = vi.mocked(fetchProviderRegistryWithCache).mock.calls[0][1];
    await fetcher();
    expect(fetchSpy).toHaveBeenCalledWith(ROUTES.API.MODELS.path, {
      method: "GET",
      cache: "no-store",
    });

    // Trigger subscription callback with updated data
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([
      ...initialFetched,
      {
        id: "m-2",
        modelId: "gpt-4o-mini",
        label: "GPT-4o Mini",
        modelType: "chat",
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
      },
    ]);
    act(() => {
      subscriberCb?.();
    });
    expect(result.current.models).toHaveLength(2);

    // Trigger subscription callback with null data (cache invalidation)
    vi.mocked(getProviderRegistryCachedData).mockReturnValue(null);
    await act(async () => {
      subscriberCb?.();
    });
    expect(fetchProviderRegistryWithCache).toHaveBeenCalledWith(
      "models",
      expect.any(Function),
      { force: false },
    );

    // Call refresh
    await act(async () => {
      await result.current.refresh();
    });
    expect(fetchProviderRegistryWithCache).toHaveBeenCalledWith(
      "models",
      expect.any(Function),
      { force: true },
    );

    // Call invalidate (no-op)
    result.current.invalidate();
  });

  it("handles error retries with Error instance and non-Error throw", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([]);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});
    vi.mocked(fetchProviderRegistryWithCache)
      .mockRejectedValueOnce(new Error("Err 1"))
      .mockRejectedValueOnce(new Error("Err 2"));

    const { result: errResult } = renderHook(() => useUserModels("chat"));

    await waitFor(() => {
      expect(errResult.current.error).toBe("Err 2");
    });
    expect(errResult.current.isLoading).toBe(false);

    // Non-error throw
    vi.mocked(fetchProviderRegistryWithCache)
      .mockRejectedValueOnce("Non error")
      .mockRejectedValueOnce("Non error");

    const { result: nonErrResult } = renderHook(() => useUserModels("chat"));

    await waitFor(() => {
      expect(nonErrResult.current.error).toBe("Failed to load models");
    });
    expect(nonErrResult.current.isLoading).toBe(false);
  });

  it("keeps structured error details after the registry retry fails", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([]);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(false);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});
    const error = { code: "UNAUTHORIZED", message: "Unauthorized" } as const;
    vi.mocked(fetchProviderRegistryWithCache)
      .mockRejectedValueOnce(new AppException(error))
      .mockRejectedValueOnce(new AppException(error));

    const { result } = renderHook(() => useUserModels("chat"));

    await waitFor(() => {
      expect(result.current.errorDetails).toEqual(error);
    });
    expect(result.current.isLoading).toBe(false);
  });

  it("falls back to an empty cached-length when the models cache is undefined", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue(undefined);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});
    vi.mocked(fetchProviderRegistryWithCache).mockResolvedValue([]);

    const { result } = renderHook(() => useUserModels("chat"));

    // undefined?.length ?? 0 → 0 → hasCached false → fetches.
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(fetchProviderRegistryWithCache).toHaveBeenCalledWith(
      "models",
      expect.any(Function),
      { force: false },
    );
    expect(result.current.models).toEqual([]);
  });

  it("invokes /api/models fetcher callback, revives Dates, and throws on non-OK responses", async () => {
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

    const createdAtIso = "2026-01-01T00:00:00.000Z";
    const updatedAtIso = "2026-01-02T00:00:00.000Z";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: "m-1", createdAt: createdAtIso, updatedAt: updatedAtIso,
            providerId: "provider-1", userId: "actor-1", modelId: "model-1",
            label: "Model 1", modelType: "chat", contextWindow: 4096,
            embeddingDimensions: null, capTools: false, capVision: false,
            capReasoning: false, capStructuredOutput: false, reasoningEffortFormat: "none",
            modelOptions: null, isManuallyAdded: false, isEnabled: true,
            providerName: "Provider 1", providerIsEnabled: true,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { result } = renderHook(() => useUserModels("chat"));
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.rawModels[0]?.createdAt).toBeInstanceOf(Date);
    expect(result.current.rawModels[0]?.updatedAt).toBeInstanceOf(Date);

    // Non-OK response with JSON error body
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(capturedFetcher!()).rejects.toThrow("Unauthorized");

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unavailable", code: "INTERNAL", ref: "abcd1234" }), { status: 500 }),
    );
    await expect(capturedFetcher!()).rejects.toMatchObject({
      error: { code: "INTERNAL", ref: "abcd1234" },
    });
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify([{ id: "bad-row" }]), { status: 200 }));
    await expect(capturedFetcher!()).rejects.toThrow("Invalid model list response");

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Invalid model filter", code: "INVALID_INPUT" }), {
        status: 400,
      }),
    );
    await expect(capturedFetcher!()).rejects.toMatchObject({
      error: { code: "INVALID_INPUT", message: "Invalid model filter" },
    });

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Private details", code: "INTERNAL" }), {
        status: 500,
      }),
    );
    await expect(capturedFetcher!()).rejects.toThrow("Failed to load models");

    const parserFailure = new Error("Model response decoder unavailable");
    const parse = vi.spyOn(modelListResponseSchema, "parse").mockImplementationOnce(() => {
      throw parserFailure;
    });
    fetchSpy.mockResolvedValueOnce(new Response("[]", { status: 200 }));
    try {
      await expect(capturedFetcher!()).rejects.toBe(parserFailure);
    } finally {
      parse.mockRestore();
    }

    // Non-OK response with unparseable body falls back to default message
    fetchSpy.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    await expect(capturedFetcher!()).rejects.toThrow("Failed to load models");
  });

  it("treats cached empty array [] with fresh cache as hydrated (no fetch, isLoading=false)", async () => {
    vi.mocked(getProviderRegistryCachedData).mockReturnValue([]);
    vi.mocked(isProviderRegistryCacheFresh).mockReturnValue(true);
    vi.mocked(subscribeProviderRegistryCache).mockReturnValue(() => {});

    const { result } = renderHook(() => useUserModels("chat"));

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.models).toEqual([]);
    expect(fetchProviderRegistryWithCache).not.toHaveBeenCalled();
  });

  it("discards in-flight resolution and rejection when cache generation increments mid-flight (sign-out)", async () => {
    providerRegistryCacheStore.cache.models.generation = 0;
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

    const { result } = renderHook(() => useUserModels("chat"));
    await waitFor(() => {
      expect(fetchProviderRegistryWithCache).toHaveBeenCalledTimes(1);
    });

    providerRegistryCacheStore.cache.models.generation += 1;
    await act(async () => {
      resolveFetch([{ id: "stale-model" }]);
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(result.current.rawModels).toEqual([]);

    let rejectFetch!: (err: Error) => void;
    vi.mocked(fetchProviderRegistryWithCache).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFetch = reject;
        }),
    );

    const { result: result2 } = renderHook(() => useUserModels("chat"));
    await waitFor(() => {
      expect(fetchProviderRegistryWithCache).toHaveBeenCalledTimes(2);
    });

    providerRegistryCacheStore.cache.models.generation += 1;
    await act(async () => {
      rejectFetch(new Error("Stale model error"));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(result2.current.error).toBeNull();
    expect(fetchProviderRegistryWithCache).toHaveBeenCalledTimes(2);
  });

  it("filterUserModelOptions filters and sorts embedding models from rawModels", () => {
    const raw = [
      {
        id: "m-emb",
        modelId: "text-emb",
        label: "Emb",
        modelType: "embedding",
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
        contextWindow: 8192,
        embeddingDimensions: 1536,
        capTools: false,
        capVision: false,
        capReasoning: false,
        capStructuredOutput: false,
        reasoningEffortFormat: "none",
      },
      {
        id: "m-chat",
        modelId: "gpt-4o",
        label: "GPT-4o",
        modelType: "chat",
        isEnabled: true,
        providerId: "p1",
        providerName: "OpenAI",
        providerIsEnabled: true,
        contextWindow: 128000,
        embeddingDimensions: null,
        capTools: true,
        capVision: true,
        capReasoning: false,
        capStructuredOutput: true,
        reasoningEffortFormat: "none",
      },
    ] as any;

    const result = filterUserModelOptions(raw, "embedding");
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("m-emb");
  });
});

