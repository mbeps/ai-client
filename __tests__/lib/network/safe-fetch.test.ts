import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";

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

  it("preserves live Request.signal when init.signal is undefined and prefers explicit init.signal", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("ok", { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const controller = new AbortController();
    const req = new Request("https://origin.example.com/stream", {
      method: "POST",
      headers: { "X-Test": "1" },
      body: "hello",
      signal: controller.signal,
    });

    await fetchWithSsrfGuard(req);
    const firstCallInit = fetchMock.mock.calls[0][1] as RequestInit;
    expect(firstCallInit.signal).toBeInstanceOf(AbortSignal);
    expect(firstCallInit.signal?.aborted).toBe(false);
    expect(firstCallInit.method).toBe("POST");

    const explicitController = new AbortController();
    await fetchWithSsrfGuard(
      new Request("https://origin.example.com/stream", {
        signal: controller.signal,
      }),
      { signal: explicitController.signal },
    );
    const secondCallInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect(secondCallInit.signal).toBe(explicitController.signal);
  });

  it("cancels response.body and throws UPSTREAM_HTTP on malformed redirect Location", async () => {
    const cancelSpy = vi.fn().mockRejectedValue(new Error("cancel failed"));
    const response = new Response("redirect", {
      status: 302,
      headers: { location: "http://[invalid" },
    });
    Object.defineProperty(response, "body", {
      value: { cancel: cancelSpy },
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(response);
    globalThis.fetch = fetchMock as typeof fetch;

    await expect(
      fetchWithSsrfGuard("https://origin.example.com/start"),
    ).rejects.toMatchObject({
      error: {
        code: ERROR_CODE.UPSTREAM_HTTP,
        message: "Invalid redirect location",
      },
    });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it("calls isBlockedUrl once for hop 0 and once per redirect hop (2 total for 1 redirect)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://origin.example.com/next" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const onFinalUrl = vi.fn();
    await fetchWithSsrfGuard("https://origin.example.com/start", undefined, {
      onFinalUrl,
    });

    expect(isBlockedUrlMock).toHaveBeenCalledTimes(2);
    expect(isBlockedUrlMock).toHaveBeenNthCalledWith(
      1,
      "https://origin.example.com/start",
    );
    expect(isBlockedUrlMock).toHaveBeenNthCalledWith(
      2,
      "https://origin.example.com/next",
    );
    expect(onFinalUrl).toHaveBeenCalledWith("https://origin.example.com/next");
  });

  it("throws FORBIDDEN when initial hop 0 URL is blocked", async () => {
    isBlockedUrlMock.mockResolvedValueOnce(true);

    await expect(
      fetchWithSsrfGuard("http://127.0.0.1/secret"),
    ).rejects.toThrow(AppException);
  });

  it("honors redirect: manual and redirect: error modes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://origin.example.com/next" },
        }),
      )
      .mockResolvedValueOnce(
        new Response("err", {
          status: 302,
          headers: { location: "https://origin.example.com/next" },
        }),
      );
    globalThis.fetch = fetchMock as typeof fetch;

    const onFinalUrl = vi.fn();
    const manualRes = await fetchWithSsrfGuard(
      "https://origin.example.com/manual",
      { redirect: "manual" },
      { onFinalUrl },
    );
    expect(manualRes.status).toBe(302);
    expect(onFinalUrl).toHaveBeenCalledWith("https://origin.example.com/manual");

    await expect(
      fetchWithSsrfGuard("https://origin.example.com/err", {
        redirect: "error",
      }),
    ).rejects.toMatchObject({
      error: {
        code: ERROR_CODE.FORBIDDEN,
        message: "Redirects are not allowed for this request",
      },
    });
  });

  it("blocks HTTPS to HTTP redirect downgrade", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://origin.example.com/insecure" },
      }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    await expect(
      fetchWithSsrfGuard("https://origin.example.com/secure"),
    ).rejects.toMatchObject({
      error: {
        code: ERROR_CODE.FORBIDDEN,
        message: "Blocked URL: HTTPS to HTTP redirect downgrade",
      },
    });
  });

  it("strips default extra auth headers and custom extraStrippedHeaders on cross-origin redirect", async () => {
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

    await fetchWithSsrfGuard(
      "https://origin.example.com/start",
      {
        headers: {
          "X-Auth-Token": "tok-1",
          "Private-Token": "tok-2",
          "X-Access-Token": "tok-3",
          "X-App-Secret": "tok-4",
          "X-Keep": "yes",
        },
      },
      {
        extraStrippedHeaders: new Set(["X-App-Secret"]),
      },
    );

    const secondCallInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect(secondCallInit.headers).toEqual({ "X-Keep": "yes" });
  });

  it("supports stripAllHeadersOnCrossOrigin and empty extraStrippedHeaders", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 307,
          headers: { location: "https://other.example.com/target" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(null, {
          status: 307,
          headers: { location: "https://other.example.com/target" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    await fetchWithSsrfGuard(
      "https://origin.example.com/start",
      { headers: { "X-Keep": "yes" } },
      { stripAllHeadersOnCrossOrigin: true },
    );
    expect((fetchMock.mock.calls[1][1] as RequestInit).headers).toEqual({});

    await fetchWithSsrfGuard(
      "https://origin.example.com/start",
      { headers: { "X-Keep": "yes" } },
      { extraStrippedHeaders: new Set() },
    );
    expect((fetchMock.mock.calls[3][1] as RequestInit).headers).toEqual({
      "X-Keep": "yes",
    });
  });

  it("converts PUT to GET on 303 redirect while preserving HEAD", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 303,
          headers: { location: "/done" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(null, {
          status: 303,
          headers: { location: "/head-done" },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    await fetchWithSsrfGuard("https://origin.example.com/put", {
      method: "PUT",
      body: "data",
    });
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe("GET");

    await fetchWithSsrfGuard("https://origin.example.com/head", {
      method: "HEAD",
    });
    expect((fetchMock.mock.calls[3][1] as RequestInit).method).toBe("HEAD");
  });
});
