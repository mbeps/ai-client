import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const isBlockedUrlMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/url-guard/is-blocked-url", () => ({
  isBlockedUrl: isBlockedUrlMock,
}));

import { fetchWithSsrfGuard } from "@/lib/network/safe-fetch";

describe("fetchWithSsrfGuard", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    isBlockedUrlMock.mockResolvedValue(false);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("strips body and sensitive headers unconditionally on cross-origin 307 redirect", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 307,
          headers: { location: "https://other.example.com/target" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const res = await fetchWithSsrfGuard("https://origin.example.com/start", {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "X-Api-Key": "secret-key",
        "Content-Type": "application/json",
        "Content-Length": "20",
        "Transfer-Encoding": "chunked",
        "X-Custom": "keep-me",
      },
      body: JSON.stringify({ secret: "payload" }),
    });

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondCallInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect(secondCallInit.body).toBeUndefined();
    expect(secondCallInit.headers).toEqual({ "X-Custom": "keep-me" });
  });

  it("preserves body and headers on same-origin 307 redirect", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 307,
          headers: { location: "https://origin.example.com/next" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const payload = JSON.stringify({ keep: true });
    const res = await fetchWithSsrfGuard("https://origin.example.com/start", {
      method: "POST",
      headers: { Authorization: "Bearer same-origin-token" },
      body: payload,
    });

    expect(res.status).toBe(200);
    const secondCallInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect(secondCallInit.body).toBe(payload);
    expect(secondCallInit.headers).toEqual({
      Authorization: "Bearer same-origin-token",
    });
  });
});
