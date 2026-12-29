import { describe, expect, it, vi, beforeEach } from "vitest";
import { DELETE, maxDuration, runtime, dynamic } from "@/app/api/chat/stop/route";
import { auth } from "@/lib/auth/auth";
import { abortChatStream } from "@/lib/chat/abort-chat-stream";
import { checkRateLimit } from "@/lib/rate-limit";

vi.mock("@/config/env", () => ({ env: { RATE_LIMIT_CHAT_RPM: 20 } }));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
}));

vi.mock("@/lib/auth/auth", () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
}));

vi.mock("@/lib/chat/abort-chat-stream", () => ({
  abortChatStream: vi.fn().mockResolvedValue({ abortedLocally: true, cancelDispatched: true }),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    value: { role: "owner", ownerId: "user-123" },
  }),
);
const mockGetInitiatorUserId = vi.hoisted(() =>
  vi.fn<() => string | undefined>(() => undefined),
);

vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/lib/chat/chat-abort-registry", () => ({
  chatAbortRegistry: {
    getInitiatorUserId: mockGetInitiatorUserId,
  },
}));

vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  })),
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

describe("DELETE /api/chat/stop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-123" },
    });
    mockGetInitiatorUserId.mockReturnValue(undefined);
  });

  it("returns 429 when rate limited and 413 when payload exceeds 4 KB", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "user-123" },
      session: { id: "session-123" },
    } as any);
    vi.mocked(checkRateLimit).mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 15,
    });

    const rateLimitedRes = await DELETE(
      new Request("http://localhost:3000/api/chat/stop", {
        method: "DELETE",
        body: JSON.stringify({ chatId: "11111111-1111-4111-8111-111111111111" }),
      }),
    );
    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.headers.get("Retry-After")).toBe("15");

    const hugeRes = await DELETE(
      new Request("http://localhost:3000/api/chat/stop", {
        method: "DELETE",
        body: JSON.stringify({ chatId: "x".repeat(5000) }),
      }),
    );
    expect(hugeRes.status).toBe(413);
  });

  it("returns 401 when user is unauthenticated", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    const req = new Request("http://localhost:3000/api/chat/stop", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId: "chat-123" }),
    });

    const res = await DELETE(req);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "Unauthorized",
      code: "UNAUTHORIZED",
    });
  });

  it("returns 400 when request body fails validation", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "user-123" },
      session: { id: "session-123" },
    } as any);

    const req = new Request("http://localhost:3000/api/chat/stop", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    const res = await DELETE(req);
    expect(res.status).toBe(400);
  });

  it("returns 404 when chat is not found or not owned by user", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "user-123" },
      session: { id: "session-123" },
    } as any);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });

    const validChatId = "11111111-1111-4111-8111-111111111111";
    const req = new Request("http://localhost:3000/api/chat/stop", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId: validChatId }),
    });

    const res = await DELETE(req);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "Chat not found or access denied",
      code: "NOT_FOUND",
    });
    expect(abortChatStream).not.toHaveBeenCalled();
  });

  it("delegates to abortChatStream and returns success", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "user-123" },
      session: { id: "session-123" },
    } as any);

    const validChatId = "11111111-1111-4111-8111-111111111111";
    const req = new Request("http://localhost:3000/api/chat/stop", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId: validChatId }),
    });

    const res = await DELETE(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({ success: true, aborted: true });
    expect(abortChatStream).toHaveBeenCalledWith(validChatId, "user-123");
  });

  it.each([
    { abortedLocally: false, cancelDispatched: true, status: 202 },
    { abortedLocally: false, cancelDispatched: false, status: 503 },
    { abortedLocally: true, cancelDispatched: false, status: 200 },
  ])("separates local abort and remote acknowledgement: %j", async ({ status, ...outcome }) => {
    vi.mocked(abortChatStream).mockResolvedValueOnce(outcome);
    const res = await DELETE(new Request("http://localhost:3000/api/chat/stop", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId: "11111111-1111-4111-8111-111111111111" }),
    }));
    expect(res.status).toBe(status);
    const body = await res.json();
    if (status === 503) {
      expect(body).toMatchObject({ code: "UPSTREAM_HTTP", ref: expect.any(String) });
    } else {
      expect(body).toEqual({ success: true, aborted: outcome.abortedLocally });
    }
  });

  it("returns 400 when body is invalid JSON", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "user-123" },
      session: { id: "session-123" },
    } as any);

    const req = new Request("http://localhost:3000/api/chat/stop", {
      method: "DELETE",
      body: "{not-valid-json",
    });

    const res = await DELETE(req);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Invalid JSON payload",
      code: "INVALID_INPUT",
    });
  });

  it("returns 500 when an unexpected exception is thrown", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "user-123" },
      session: { id: "session-123" },
    } as any);
    mockRequireAccess.mockRejectedValueOnce(new Error("DB failure"));

    const validChatId = "11111111-1111-4111-8111-111111111111";
    const req = new Request("http://localhost:3000/api/chat/stop", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId: validChatId }),
    });

    const res = await DELETE(req);
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.code).toBe("INTERNAL");
    expect(data.error).toContain("Something went wrong");
  });

  it("exports correct Next.js route segment configuration", () => {
    expect(maxDuration).toBe(30);
    expect(runtime).toBe("nodejs");
    expect(dynamic).toBe("force-dynamic");
  });
});
