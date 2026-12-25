import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const mockRealtimeState = vi.hoisted(() => ({
  messages: {
    all: [] as Array<{ data?: unknown } | null>,
    delta: [] as Array<{ data?: unknown } | null>,
  },
  error: null as Error | null,
  connectionStatus: "open" as string,
  lastOptions: null as null | {
    token: () => Promise<unknown>;
    enabled: boolean;
  },
}));

vi.mock("inngest/react", () => ({
  useRealtime: (opts: { token: () => Promise<unknown>; enabled: boolean }) => {
    mockRealtimeState.lastOptions = opts;
    return mockRealtimeState;
  },
}));

vi.mock("@/lib/inngest/realtime-url", () => ({
  getRealtimeApiBaseUrl: () => "http://localhost:8288",
}));

import { useInngestRealtimeMessages } from "@/hooks/use-inngest-realtime-messages";

describe("useInngestRealtimeMessages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRealtimeState.messages = { all: [], delta: [] };
    mockRealtimeState.error = null;
    mockRealtimeState.connectionStatus = "open";
    mockRealtimeState.lastOptions = null;
  });

  it("ingests new messages incrementally with O(Δ) cursor, handles shrink, and deduplicates via WeakSet", () => {
    const events: string[] = [];
    const msg1 = { data: { type: "a" } };
    const msg2 = { data: { type: "b" } };
    const msgEmpty = { data: undefined };
    mockRealtimeState.messages = { all: [msg1, msgEmpty, null], delta: [] };

    const { rerender } = renderHook(
      ({ channelKey, onEvent }) =>
        useInngestRealtimeMessages<{ type: string }, any, readonly ["stream"]>({
          channelKey,
          channel: {} as any,
          topics: ["stream"] as const,
          token: async () => "tok",
          enabled: true,
          onEvent,
        }),
      {
        initialProps: {
          channelKey: "ch-1",
          onEvent: (e: { type: string }) => events.push(e.type),
        },
      },
    );

    expect(events).toEqual(["a"]);

    // Non-memoized callback + new array reference of same length skips already-indexed items
    mockRealtimeState.messages = {
      all: [msg1, msgEmpty, null],
      delta: [],
    };
    rerender({
      channelKey: "ch-1",
      onEvent: (e: { type: string }) => events.push(`new:${e.type}`),
    });
    expect(events).toEqual(["a"]);

    // Appending a message calls the latest callback ref only for the new item
    mockRealtimeState.messages = {
      all: [msg1, msgEmpty, null, msg2],
      delta: [],
    };
    rerender({
      channelKey: "ch-1",
      onEvent: (e: { type: string }) => events.push(`latest:${e.type}`),
    });
    expect(events).toEqual(["a", "latest:b"]);

    // Array shrink resets cursor without re-emitting already-seen WeakSet entries
    const msg3 = { data: { type: "c" } };
    mockRealtimeState.messages = { all: [msg1, msg3], delta: [] };
    rerender({
      channelKey: "ch-1",
      onEvent: (e: { type: string }) => events.push(`shrink:${e.type}`),
    });
    expect(events).toEqual(["a", "latest:b", "shrink:c"]);

    // Changing channelKey resets WeakSet so the same object identity processes again
    mockRealtimeState.messages = { all: [msg1], delta: [] };
    rerender({
      channelKey: "ch-2",
      onEvent: (e: { type: string }) => events.push(`ch2:${e.type}`),
    });
    expect(events).toEqual(["a", "latest:b", "shrink:c", "ch2:a"]);
  });

  it("falls back to messages.delta when messages.all is empty", () => {
    const onEvent = vi.fn();
    mockRealtimeState.messages = {
      all: [],
      delta: [{ data: { type: "delta-1" } }],
    };

    renderHook(() =>
      useInngestRealtimeMessages<{ type: string }, any, readonly ["stream"]>({
        channelKey: "ch-delta",
        channel: {} as any,
        topics: ["stream"] as const,
        token: async () => "tok",
        enabled: true,
        onEvent,
      }),
    );

    expect(onEvent).toHaveBeenCalledWith({ type: "delta-1" });
  });

  it("short-circuits subscription and calls onAccessDenied on 403/404 token error", async () => {
    const onAccessDenied = vi.fn();
    const deniedErr = Object.assign(new Error("Forbidden"), {
      code: ERROR_CODE.FORBIDDEN,
    });
    const token = vi.fn().mockRejectedValueOnce(deniedErr).mockRejectedValueOnce(new Error("Network"));

    const { rerender } = renderHook(() =>
      useInngestRealtimeMessages({
        channelKey: "ch-auth",
        channel: {} as any,
        topics: ["stream"] as const,
        token,
        enabled: true,
        onEvent: vi.fn(),
        onAccessDenied,
      }),
    );

    expect(mockRealtimeState.lastOptions?.enabled).toBe(true);

    await act(async () => {
      await expect(mockRealtimeState.lastOptions?.token()).rejects.toThrow(
        "Forbidden",
      );
    });

    expect(onAccessDenied).toHaveBeenCalledTimes(1);
    expect(mockRealtimeState.lastOptions?.enabled).toBe(false);

    // Non-access errors do not invoke onAccessDenied
    rerender();
    await act(async () => {
      await expect(mockRealtimeState.lastOptions?.token()).rejects.toThrow(
        "Network",
      );
    });
    expect(onAccessDenied).toHaveBeenCalledTimes(1);
  });

  it("ignores stale access-denied rejection after switching channels", async () => {
    const onAccessDenied = vi.fn();
    let rejectFirst!: (err: Error) => void;
    const firstToken = vi.fn(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectFirst = reject;
        }),
    );

    const { rerender } = renderHook(
      ({ channelKey, token }) =>
        useInngestRealtimeMessages({
          channelKey,
          channel: {} as any,
          topics: ["stream"] as const,
          token,
          enabled: true,
          onEvent: vi.fn(),
          onAccessDenied,
        }),
      { initialProps: { channelKey: "ch-1", token: firstToken } },
    );

    const inFlightCall = mockRealtimeState.lastOptions?.token();

    rerender({
      channelKey: "ch-2",
      token: vi.fn().mockResolvedValue("tok-2"),
    });

    await act(async () => {
      rejectFirst(
        Object.assign(new Error("Forbidden"), { code: ERROR_CODE.FORBIDDEN }),
      );
      await expect(inFlightCall).rejects.toThrow("Forbidden");
    });

    expect(onAccessDenied).not.toHaveBeenCalled();
    expect(mockRealtimeState.lastOptions?.enabled).toBe(true);
  });
});
