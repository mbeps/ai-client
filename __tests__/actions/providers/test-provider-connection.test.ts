import { beforeEach, describe, expect, it, vi } from "vitest";

const chainable = vi.hoisted(() => {
  const c: Record<string, ReturnType<typeof vi.fn>> = {};
  c.select = vi.fn(() => c);
  c.from = vi.fn(() => c);
  c.where = vi.fn(() => c);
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

import { testProviderConnection } from "@/actions/providers/test-provider-connection";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";

const PROV_ID = "11111111-1111-4111-8111-111111111111";

describe("testProviderConnection action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    isBlockedUrlMock.mockResolvedValue(false);
    decodeProviderRecordMock.mockReturnValue({
      apiKey: "sk-test",
      headers: { "X-Custom-Header": "custom-val" },
      row: {
        id: PROV_ID,
        baseUrl: "https://api.openai.com/v1/",
      },
    });
  });

  it("returns INVALID_INPUT for non-UUID providerId", async () => {
    const res = await testProviderConnection("not-a-uuid");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("returns ok false if provider does not exist", async () => {
    chainable.where.mockResolvedValueOnce([]);

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
      expect(res.error.message).toBe("Provider not found");
    }
  });

  it("returns ok false if provider URL is blocked by SSRF guard", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "http://169.254.169.254" },
    ]);
    isBlockedUrlMock.mockResolvedValueOnce(true);

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
      expect(res.error.message).toBe("Provider URL is blocked by SSRF guard");
    }
  });

  it("verifies connection successfully with apiKey and custom headers", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1/" },
    ]);

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toEqual({ connected: true });
    }
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        method: "GET",
        headers: {
          Authorization: "Bearer sk-test",
          "X-Custom-Header": "custom-val",
        },
        redirect: "error",
        signal: expect.any(AbortSignal),
      }),
    );
    vi.unstubAllGlobals();
  });

  it("verifies connection successfully when apiKey is not present", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.ollama.com" },
    ]);

    decodeProviderRecordMock.mockReturnValueOnce({
      apiKey: null,
      headers: {},
      row: {
        id: PROV_ID,
        baseUrl: "https://api.ollama.com",
      },
    });

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.ollama.com/models",
      expect.objectContaining({
        method: "GET",
        headers: {},
        redirect: "error",
        signal: expect.any(AbortSignal),
      }),
    );
    vi.unstubAllGlobals();
  });

  it("handles non-ok response from provider endpoint", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
    ]);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
      expect(res.error.message).toBe("Provider responded with status 401");
    }
    vi.unstubAllGlobals();
  });

  it("returns 404 tailored message when status is 404", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://openrouter.ai/api/fs" },
    ]);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
      expect(res.error.message).toContain("Check the base URL (it usually ends with /v1).");
    }
    vi.unstubAllGlobals();
  });

  it("handles fetch rejection gracefully", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
    ]);

    const fetchMock = vi.fn().mockRejectedValue(new Error("Connection refused"));
    vi.stubGlobal("fetch", fetchMock);

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
      expect(res.error.message).toBe("Connection test failed");
    }
    vi.unstubAllGlobals();
  });

  it("handles non-Error rejection gracefully", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
    ]);

    const fetchMock = vi.fn().mockRejectedValue("Unknown fatal error");
    vi.stubGlobal("fetch", fetchMock);

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
      expect(res.error.message).toBe("Connection test failed");
    }
    vi.unstubAllGlobals();
  });

  it("cancels response.body on both ok and non-ok responses", async () => {
    const cancelOk = vi.fn().mockResolvedValue(undefined);
    const cancelErr = vi.fn().mockRejectedValue(new Error("cancel failed"));
    chainable.where
      .mockResolvedValueOnce([{ id: PROV_ID, baseUrl: "https://api.openai.com/v1///" }])
      .mockResolvedValueOnce([{ id: PROV_ID, baseUrl: "https://api.openai.com/v1///" }]);
    decodeProviderRecordMock.mockReturnValue({
      apiKey: "sk-test",
      headers: { authorization: "Bearer custom-override" },
      row: { id: PROV_ID, baseUrl: "https://api.openai.com/v1///" },
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, body: { cancel: cancelOk } })
      .mockResolvedValueOnce({ ok: false, status: 500, body: { cancel: cancelErr } });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const okRes = await testProviderConnection(PROV_ID);
      expect(okRes.ok).toBe(true);
      expect(cancelOk).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://api.openai.com/v1/models",
        expect.objectContaining({
          headers: { authorization: "Bearer custom-override" },
        }),
      );

      const errRes = await testProviderConnection(PROV_ID);
      expect(errRes.ok).toBe(false);
      expect(cancelErr).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns PROVIDER_KEY_CORRUPTED when decodeProviderRecord throws ProviderKeyCorruptedError", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
    ]);
    decodeProviderRecordMock.mockImplementationOnce(() => {
      throw new ProviderKeyCorruptedError("Corrupted key");
    });

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.PROVIDER_KEY_CORRUPTED);
    }
  });

  it("handles unexpected error from decodeProviderRecord via defineAction", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, baseUrl: "https://api.openai.com/v1" },
    ]);
    decodeProviderRecordMock.mockImplementationOnce(() => {
      throw new Error("Unexpected decode failure");
    });

    const res = await testProviderConnection(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INTERNAL);
    }
  });
});
