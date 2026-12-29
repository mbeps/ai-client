import { beforeEach, describe, expect, it, vi } from "vitest";

const chainable = vi.hoisted(() => {
  const c: Record<string, ReturnType<typeof vi.fn>> = {};
  c.select = vi.fn(() => c);
  c.from = vi.fn(() => c);
  c.where = vi.fn(() => c);
  c.insert = vi.fn(() => c);
  c.values = vi.fn(() => c);
  c.onConflictDoNothing = vi.fn(() => c);
  c.update = vi.fn(() => c);
  c.set = vi.fn(() => c);
  c.delete = vi.fn(() => c);
  c.returning = vi.fn(() => Promise.resolve([]));
  c.transaction = vi.fn(async (fn: (tx: typeof c) => Promise<unknown>) => fn(c));
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const isBlockedUrlMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/url-guard/is-blocked-url", () => ({
  isBlockedUrl: isBlockedUrlMock,
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user_test_1" },
  }),
}));

const decodeProviderRecordMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/providers/decode-provider-record", () => ({
  decodeProviderRecord: decodeProviderRecordMock,
}));

vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: vi.fn(),
}));

const unbindDeletedModelRefsMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db/unbind-array-refs/unbind-deleted-model-refs", () => ({
  unbindDeletedModelRefs: unbindDeletedModelRefsMock,
}));

import { syncProviderModels } from "@/actions/models/sync-provider-models";
import { ERROR_CODE } from "@/lib/error/error-code";

const PROV_ID = "11111111-1111-4111-8111-111111111111";

describe("syncProviderModels action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReset().mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.onConflictDoNothing.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.returning.mockReset().mockResolvedValue([]);
    chainable.transaction.mockImplementation(
      async (fn: (tx: typeof chainable) => Promise<unknown>) => fn(chainable),
    );
    isBlockedUrlMock.mockResolvedValue(false);
    decodeProviderRecordMock.mockReturnValue({
      apiKey: "test-api-key",
      headers: { "X-Custom": "custom-val" },
      row: {
        id: PROV_ID,
        name: "Test Provider",
        baseUrl: "https://api.openai.com/v1",
      },
    });
  });

  it("returns INVALID_INPUT for non-UUID providerId", async () => {
    const res = await syncProviderModels("not-a-uuid");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND if provider does not exist or user does not own it", async () => {
    chainable.where.mockResolvedValueOnce([]);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.NOT_FOUND);
      expect(result.error.message).toBe("Not Found");
    }
  });

  it("returns FORBIDDEN if provider URL is blocked by SSRF guard", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "http://127.0.0.1:8000" },
    ]);
    isBlockedUrlMock.mockResolvedValueOnce(true);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.FORBIDDEN);
      expect(result.error.message).toBe("Provider URL is blocked by SSRF guard");
    }
  });

  it("returns UPSTREAM_HTTP when primary /models endpoint returns HTTP error and does not wipe models", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1/" },
    ]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
      })
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
      expect(result.error.message).toBe(
        "Failed to fetch models from provider (HTTP 500)",
      );
    }

    expect(chainable.delete).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("returns tailored 404 message when endpoint returns 404", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://openrouter.ai/api/fs" },
    ]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
      })
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
      expect(result.error.message).toContain(
        "The provider returned HTTP 404 for https://openrouter.ai/api/fs/models. Check the base URL (it usually ends with /v1).",
      );
    }

    vi.unstubAllGlobals();
  });

  it("returns UPSTREAM_HTTP when primary /models endpoint throws network error and does not wipe models", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1/" },
    ]);

    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network timeout"))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
      expect(result.error.message).toBe("Failed to fetch models from provider");
    }

    expect(chainable.delete).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("continues sync when optional /embeddings/models fails but primary /models succeeds", async () => {
    const providerRow = {
      id: PROV_ID,
      baseUrl: "https://api.openai.com/v1/",
    };

    chainable.where
      .mockResolvedValueOnce([providerRow])
      .mockResolvedValueOnce([]);
    chainable.returning.mockResolvedValueOnce([{ id: "m-new-1" }]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({
          data: [{ id: "gpt-4o" }],
        })), { status: 200 }))
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        added: 1,
        unchanged: 0,
        deleted: 0,
        limitExceeded: false,
        totalDiscovered: 1,
      });
    }

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        signal: expect.any(AbortSignal),
      }),
    );

    vi.unstubAllGlobals();
  });

  it("handles Error thrown during optional endpoint fetch", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
      ])
      .mockResolvedValueOnce([]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }))
      .mockRejectedValueOnce(new Error("Optional network fail"));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        added: 0,
        unchanged: 0,
        deleted: 0,
        limitExceeded: false,
        totalDiscovered: 0,
      });
    }

    vi.unstubAllGlobals();
  });

  it("handles non-Error thrown during optional endpoint fetch", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
      ])
      .mockResolvedValueOnce([]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }))
      .mockRejectedValueOnce("String error in optional probe");

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        added: 0,
        unchanged: 0,
        deleted: 0,
        limitExceeded: false,
        totalDiscovered: 0,
      });
    }

    vi.unstubAllGlobals();
  });

  it("returns MODEL_MALFORMED_ID if standard or embedding endpoints return empty or missing model IDs", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
    ]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({
          data: [{ id: undefined }, { id: "   " }, { id: "gpt-4o" }],
        })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({
          data: [{ id: "" }, { id: undefined }, { id: "   " }],
        })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.MODEL_MALFORMED_ID);
      expect((result.error as any).invalidCount).toBe(5);
    }

    vi.unstubAllGlobals();
  });

  it("returns UPSTREAM_HTTP when primary /models endpoint throws non-Error and does not wipe models", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1/" },
    ]);

    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce("Connection refused")
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
      expect(result.error.message).toBe(
        "Failed to fetch models from provider",
      );
    }

    expect(chainable.delete).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("fetches and synchronizes models with chat, embedding, both types, existing updates, and manual skips using batch operations", async () => {
    const providerRow = {
      id: PROV_ID,
      baseUrl: "https://api.openai.com/v1/",
    };

    chainable.where
      .mockResolvedValueOnce([providerRow])
      .mockResolvedValueOnce([
        {
          id: "m-existing-chat",
          modelId: "existing-chat-model",
          modelType: "chat",
          isManuallyAdded: false,
        },
        {
          id: "m-manual",
          modelId: "manual-model",
          modelType: "chat",
          isManuallyAdded: true,
        },
      ]);
    chainable.returning.mockResolvedValueOnce([
      { id: "m-gpt-4o" },
      { id: "m-dual" },
    ]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({
          data: [
            { id: "gpt-4o" },
            { id: "existing-chat-model" },
            { id: "dual-model" },
            { id: "manual-model" },
          ],
        })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({
          data: [{ id: "existing-chat-model" }, { id: "dual-model" }],
        })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        added: 2,
        unchanged: 2,
        deleted: 0,
        limitExceeded: false,
        totalDiscovered: 4,
      });
    }

    expect(chainable.insert).toHaveBeenCalledTimes(1);
    expect(chainable.onConflictDoNothing).toHaveBeenCalledTimes(1);
    const insertValues = chainable.values.mock.calls[0][0];
    expect(insertValues).toHaveLength(2);
    expect(insertValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          modelId: "gpt-4o",
          isEnabled: false,
          contextWindow: 128000,
          capTools: false,
        }),
        expect.objectContaining({
          modelId: "dual-model",
          isEnabled: false,
        }),
      ]),
    );

    expect(chainable.update).toHaveBeenCalledTimes(1);
    const setValues = chainable.set.mock.calls[0][0];
    expect(setValues).toMatchObject({
      modelType: "both",
    });

    vi.unstubAllGlobals();
  });

  it("deletes synced models that have been removed from the provider API, preserving manual models", async () => {
    const providerRow = {
      id: PROV_ID,
      baseUrl: "https://api.openai.com/v1/",
    };

    chainable.where
      .mockResolvedValueOnce([providerRow])
      .mockResolvedValueOnce([
        {
          id: "m-old",
          modelId: "old-removed-model",
          modelType: "chat",
          isManuallyAdded: false,
        },
        {
          id: "m-manual",
          modelId: "manual-model",
          modelType: "chat",
          isManuallyAdded: true,
        },
        {
          id: "m-gpt-4o",
          modelId: "gpt-4o",
          modelType: "chat",
          isManuallyAdded: false,
        },
      ]);

    chainable.returning.mockResolvedValueOnce([{ id: "m-old" }]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({
          data: [{ id: "gpt-4o" }],
        })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        added: 0,
        unchanged: 1,
        deleted: 1,
        limitExceeded: false,
        totalDiscovered: 1,
      });
    }

    expect(chainable.transaction).toHaveBeenCalledOnce();
    expect(chainable.delete).toHaveBeenCalledOnce();

    vi.unstubAllGlobals();
  });

  it("caps inserted models at 1000 while keeping full discoveredModelIds so models #1001+ are not deleted (PE-05)", async () => {
    const providerRow = {
      id: PROV_ID,
      baseUrl: "https://api.openai.com/v1",
    };

    chainable.where
      .mockResolvedValueOnce([providerRow])
      .mockResolvedValueOnce([
        {
          id: "m-1002",
          modelId: "model-1002",
          modelType: "chat",
          isManuallyAdded: false,
        },
      ]);

    const largeModelList = Array.from({ length: 1005 }, (_, i) => ({
      id: `model-${i}`,
    }));
    chainable.returning.mockResolvedValueOnce(
      Array.from({ length: 1000 }, (_, i) => ({ id: `m-inserted-${i}` })),
    );

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: largeModelList })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        added: 1000,
        unchanged: 0,
        deleted: 0,
        limitExceeded: true,
        totalDiscovered: 1005,
      });
    }

    expect(chainable.insert).toHaveBeenCalledTimes(1);
    expect(chainable.values.mock.calls[0][0]).toHaveLength(1000);
    expect(chainable.delete).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("handles pure embedding model discovery and header build without apiKey", async () => {
    decodeProviderRecordMock.mockReturnValueOnce({
      baseUrl: "https://api.openai.com/v1",
      apiKey: null,
      headers: { "X-Custom": "val" },
    });

    const providerRow = {
      id: PROV_ID,
      baseUrl: "https://api.openai.com/v1",
    };

    chainable.where
      .mockResolvedValueOnce([providerRow])
      .mockResolvedValueOnce([]);
    chainable.returning.mockResolvedValueOnce([{ id: "m-new-1" }]);

    // standard models returns embedding model id to trigger isEmbeddingModelId branch
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [{ id: "text-embedding-3-small" }] })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.added).toBe(1);
    }

    vi.unstubAllGlobals();
  });

  it("skips stale deletion when upstream returns empty model list (PE-05)", async () => {
    const providerRow = {
      id: PROV_ID,
      baseUrl: "https://api.openai.com/v1",
    };

    chainable.where
      .mockResolvedValueOnce([providerRow])
      .mockResolvedValueOnce([
        {
          id: "m-stale",
          modelId: "stale-model",
          modelType: "chat",
          isManuallyAdded: false,
        },
      ]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.deleted).toBe(0);
    }
    expect(chainable.delete).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("handles unexpected error rethrown as INTERNAL via defineAction", async () => {
    chainable.where.mockRejectedValueOnce(new Error("Unexpected DB crash"));

    const result = await syncProviderModels(PROV_ID);
    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INTERNAL" }),
    });
  });

  it("detects reasoning effort format for openrouter, openai, and pattern-matched models", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: PROV_ID, baseUrl: "https://openrouter.ai/api/v1" },
      ])
      .mockResolvedValueOnce([]); // No existing models

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({
          data: [
            {
              id: "openrouter/model-a",
              supported_parameters: ["include_reasoning"],
            },
            {
              id: "openai/model-b",
              supported_parameters: ["reasoning_effort"],
            },
            {
              id: "deepseek/deepseek-r1",
              supported_parameters: [],
            },
          ],
        })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    expect(chainable.values).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          modelId: "openrouter/model-a",
          capReasoning: true,
          reasoningEffortFormat: "openrouter",
        }),
        expect.objectContaining({
          modelId: "openai/model-b",
          capReasoning: true,
          reasoningEffortFormat: "openai",
        }),
        expect.objectContaining({
          modelId: "deepseek/deepseek-r1",
          capReasoning: true,
          reasoningEffortFormat: "none",
        }),
      ]),
    );

    vi.unstubAllGlobals();
  });

  it("handles non-array payload.data on optional /embeddings/models and ProviderKeyCorruptedError (PE-05)", async () => {
    const { ProviderKeyCorruptedError } = await import(
      "@/lib/error/provider-key-corrupted-error"
    );
    chainable.where
      .mockResolvedValueOnce([
        { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
      ])
      .mockResolvedValueOnce([]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [{ id: "gpt-4o" }] })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: "not-an-array" })), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const okRes = await syncProviderModels(PROV_ID);
    expect(okRes.ok).toBe(true);

    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
    ]);
    decodeProviderRecordMock.mockImplementationOnce(() => {
      throw new ProviderKeyCorruptedError("Corrupted key");
    });

    const corruptedRes = await syncProviderModels(PROV_ID);
    expect(corruptedRes.ok).toBe(false);
    if (!corruptedRes.ok) {
      expect(corruptedRes.error.code).toBe(ERROR_CODE.PROVIDER_KEY_CORRUPTED);
    }

    vi.unstubAllGlobals();
  });

  it.each([JSON.stringify({ data: "not-an-array" }), "{"])("rejects invalid models payload %s with UPSTREAM_HTTP", async (body) => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
    ]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(body, { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatchObject({
        code: ERROR_CODE.UPSTREAM_HTTP,
        message: "Invalid /models response format from provider",
      });
    }
    vi.unstubAllGlobals();
  });

  it("counts only actually inserted rows from onConflictDoNothing().returning() on concurrent conflicts", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
      ])
      .mockResolvedValueOnce([]);
    // 2 models discovered, but only 1 inserted due to concurrent conflict
    chainable.returning.mockResolvedValueOnce([{ id: "m-1" }]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(({
          data: [{ id: "gpt-4o" }, { id: "gpt-4o-mini" }],
        })), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(({ data: [] })), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncProviderModels(PROV_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.added).toBe(1);
      expect(result.value.unchanged).toBe(0);
    }
    vi.unstubAllGlobals();
  });

  it("rejects oversized /models response, cancels non-ok body, and rejects malformed/control-char model IDs", async () => {
    const cancelBody = vi.fn().mockResolvedValue(undefined);
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1///" },
    ]);

    const fetchMockOversized = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("{}", {
          status: 200,
          headers: { "content-length": String(11 * 1024 * 1024) },
        }),
      )
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        body: { cancel: cancelBody },
      });
    vi.stubGlobal("fetch", fetchMockOversized);

    const oversizedRes = await syncProviderModels(PROV_ID);
    expect(oversizedRes.ok).toBe(false);
    if (!oversizedRes.ok) {
      expect(oversizedRes.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
    }
    expect(cancelBody).toHaveBeenCalledTimes(1);

    // Optional /embeddings/models oversized response returns [] and allows primary sync
    chainable.where
      .mockResolvedValueOnce([
        { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
      ])
      .mockResolvedValueOnce([]);
    chainable.returning.mockResolvedValueOnce([{ id: "m-1" }]);
    const fetchMockOptionalOversized = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ id: "gpt-4o" }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response("{}", {
          status: 200,
          headers: { "content-length": String(11 * 1024 * 1024) },
        }),
      );
    vi.stubGlobal("fetch", fetchMockOptionalOversized);
    const optOversizedRes = await syncProviderModels(PROV_ID);
    expect(optOversizedRes.ok).toBe(true);

    // Malformed IDs: numeric, >255 chars, \0
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1///" },
    ]);
    decodeProviderRecordMock.mockReturnValueOnce({
      apiKey: "test-api-key",
      headers: { authorization: "Bearer override-key" },
      row: {
        id: PROV_ID,
        name: "Test Provider",
        baseUrl: "https://api.openai.com/v1///",
      },
    });
    const fetchMockMalformed = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ id: 123 }, { id: "a".repeat(256) }, { id: "bad\0id" }],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMockMalformed);

    const malformedRes = await syncProviderModels(PROV_ID);
    expect(malformedRes.ok).toBe(false);
    if (!malformedRes.ok) {
      expect(malformedRes.error.code).toBe(ERROR_CODE.MODEL_MALFORMED_ID);
      if ("invalidCount" in malformedRes.error) {
        expect(malformedRes.error.invalidCount).toBe(3);
      }
    }
    expect(fetchMockMalformed).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        headers: { authorization: "Bearer override-key" },
      }),
    );

    vi.unstubAllGlobals();
  });

  it("unbinds deleted stale synced models via unbindDeletedModelRefs", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
      ])
      .mockResolvedValueOnce([
        {
          id: "stale-1",
          modelId: "old-model",
          modelType: "chat",
          isManuallyAdded: false,
        },
      ]);
    chainable.returning
      .mockResolvedValueOnce([{ id: "new-1" }])
      .mockResolvedValueOnce([{ id: "stale-1", modelId: "old-model" }]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ id: "gpt-4o" }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const res = await syncProviderModels(PROV_ID);
    expect(res.ok).toBe(true);
    expect(unbindDeletedModelRefsMock).toHaveBeenCalledWith(
      chainable,
      "user_test_1",
      [{ id: "stale-1", modelId: "old-model" }],
    );
    vi.unstubAllGlobals();
  });
});
