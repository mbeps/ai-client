import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({ env: { RATE_LIMIT_CHAT_RPM: 20 } }));

vi.mock("@/lib/auth/auth", () => ({
  auth: {
    api: {
      getSession: vi.fn().mockResolvedValue({
        user: { id: "u1", name: "Alice Smith", email: "alice@example.com" },
      }),
    },
  },
}));

vi.mock("@/lib/inngest/client", () => ({
  inngest: { send: vi.fn().mockResolvedValue({ ids: ["evt-1"] }) },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    value: { role: "owner", ownerId: "u1" },
  }),
);
const mockChatAbortHas = vi.hoisted(() => vi.fn(() => false));
const mockFetchUserInngestRuns = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ ok: true, value: [] }),
);

vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/lib/chat/chat-abort-registry", () => ({
  chatAbortRegistry: {
    has: mockChatAbortHas,
  },
}));

vi.mock("@/lib/inngest/run-service/fetch-user-inngest-runs", () => ({
  fetchUserInngestRuns: mockFetchUserInngestRuns,
}));

const mockDbSelect = vi.hoisted(() => {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([{ id: "22222222-2222-4222-8222-222222222222" }]),
  };
  return {
    select: vi.fn(() => chain),
    chain,
  };
});

vi.mock("@/drizzle/db", () => ({ db: mockDbSelect }));
vi.mock("@/drizzle/schemas/chat-schema", () => ({
  message: { id: "id", chatId: "chatId" },
}));

const mockIsUserStorageFull = vi.hoisted(() =>
  vi.fn().mockResolvedValue(false),
);

vi.mock("@/lib/storage/storage-quota", () => ({
  isUserStorageFull: mockIsUserStorageFull,
  STORAGE_LIMIT_MESSAGE:
    "Storage limit reached. Free up space in Settings > Storage.",
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(),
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

import { POST, maxDuration, runtime, dynamic } from "@/app/api/chat/route";
import { auth } from "@/lib/auth/auth";
import { inngest } from "@/lib/inngest/client";
import { checkRateLimit } from "@/lib/rate-limit";

vi.mocked(checkRateLimit).mockReturnValue({
  allowed: false,
  retryAfterSeconds: 42,
});

describe("POST /api/chat — rate limiting (T9.1)", () => {
  beforeEach(() => {
    vi.mocked(checkRateLimit).mockClear();
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: false,
      retryAfterSeconds: 42,
    });
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "u1" },
    });
    mockChatAbortHas.mockReturnValue(false);
    mockFetchUserInngestRuns.mockResolvedValue({ ok: true, value: [] });
    mockDbSelect.chain.where.mockResolvedValue([
      { id: "22222222-2222-4222-8222-222222222222" },
    ]);
  });

  it("returns 404 when chat does not exist or user does not own it", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("Chat not found or access denied");
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After header when the limiter blocks", async () => {
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("Rate limit exceeded");
    expect(checkRateLimit).toHaveBeenCalledWith("chat:u1", expect.any(Number));
  });

  it("does not return 429 when allowed", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
      }),
    });
    const res = await POST(req);
    // Route proceeds past rate limit; may fail later on provider resolution
    // but must not be a rate-limit response.
    expect(res.status).not.toBe(429);
  });

  it("forwards the session user's name and email to the Inngest event", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
      }),
    });

    await POST(req);

    expect(inngest.send).toHaveBeenCalledWith({
      name: "chat/response.generate",
      data: expect.objectContaining({
        userId: "u1",
        userName: "Alice Smith",
        userEmail: "alice@example.com",
      }),
    });
  });

  it("returns 401 when user session is missing", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(null as any);

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "Unauthorized",
      code: "UNAUTHORIZED",
    });
  });

  it("returns 400 when request body is not valid JSON", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: "{not-valid-json",
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Invalid JSON payload",
      code: "INVALID_INPUT",
    });
  });

  it("returns 413 when payload exceeds 64 KB and 404 when userMessageId is missing in chat", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    const hugeRes = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({ pad: "a".repeat(70 * 1024) }),
      }),
    );
    expect(hugeRes.status).toBe(413);

    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "owner", ownerId: "u1" },
    });
    mockDbSelect.chain.where.mockResolvedValueOnce([]);
    const missingMsgRes = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          chatId: "11111111-1111-4111-8111-111111111111",
          userMessageId: "22222222-2222-4222-8222-222222222222",
        }),
      }),
    );
    expect(missingMsgRes.status).toBe(404);
  });

  it("preserves 409 conflict precedence over 404 when active run exists and user message is missing", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [{ type: "chat", entityId: "11111111-1111-4111-8111-111111111111" }] });
    mockDbSelect.chain.where.mockResolvedValueOnce([]);

    const res = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          chatId: "11111111-1111-4111-8111-111111111111",
          userMessageId: "22222222-2222-4222-8222-222222222222",
        }),
      }),
    );
    expect(res.status).toBe(409);
  });

  it("returns 409 when chatAbortRegistry reports active stream and 403 when forbidden", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    mockChatAbortHas.mockReturnValueOnce(true);
    const abortRes = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          chatId: "11111111-1111-4111-8111-111111111111",
          userMessageId: "22222222-2222-4222-8222-222222222222",
        }),
      }),
    );
    expect(abortRes.status).toBe(409);

    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });
    const forbiddenRes = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          chatId: "11111111-1111-4111-8111-111111111111",
          userMessageId: "22222222-2222-4222-8222-222222222222",
        }),
      }),
    );
    expect(forbiddenRes.status).toBe(403);

    mockRequireAccess.mockRejectedValueOnce("non-error failure");
    const nonErrRes = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          chatId: "11111111-1111-4111-8111-111111111111",
          userMessageId: "22222222-2222-4222-8222-222222222222",
        }),
      }),
    );
    expect(nonErrRes.status).toBe(500);

    const noStackErr = new Error("no stack");
    noStackErr.stack = undefined;
    mockRequireAccess.mockRejectedValueOnce(noStackErr);
    const noStackRes = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          chatId: "11111111-1111-4111-8111-111111111111",
          userMessageId: "22222222-2222-4222-8222-222222222222",
        }),
      }),
    );
    expect(noStackRes.status).toBe(500);
  });

  it("returns 400 when schema validation fails", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        // missing required chatId and userMessageId
        model: "gpt-4o",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.error).toBe("Invalid request");
    expect(body.code).toBe("INVALID_INPUT");
  });

  it("normalizes empty or whitespace model string to undefined", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
        model: "   ",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(inngest.send).toHaveBeenCalledWith({
      name: "chat/response.generate",
      data: expect.objectContaining({
        model: undefined,
      }),
    });
  });

  it("forwards reasoningEffort when provided in chat request payload", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
        model: "o3-mini",
        reasoningEffort: "high",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(inngest.send).toHaveBeenCalledWith({
      name: "chat/response.generate",
      data: expect.objectContaining({
        model: "o3-mini",
        reasoningEffort: "high",
      }),
    });
  });

  it("forwards selectedAgentId and subagentIds when provided in chat request payload", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
        selectedAgentId: "33333333-3333-4333-8333-333333333333",
        subagentsEnabled: true,
        subagentIds: [
          "builtin:researcher",
          "44444444-4444-4444-8444-444444444444",
        ],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(inngest.send).toHaveBeenCalledWith({
      name: "chat/response.generate",
      data: expect.objectContaining({
        selectedAgentId: "33333333-3333-4333-8333-333333333333",
        subagentsEnabled: true,
        subagentIds: [
          "builtin:researcher",
          "44444444-4444-4444-8444-444444444444",
        ],
      }),
    });
  });

  it("returns 500 when database or inngest dispatch throws an error", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    mockRequireAccess.mockRejectedValueOnce(
      new Error("Database connection lost"),
    );

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; code: string; ref: string };
    expect(body.code).toBe("INTERNAL");
    expect(body.error).toContain("An internal error occurred");
    expect(body.ref).toBeDefined();
  });

  it("returns 507 with STORAGE_LIMIT_EXCEEDED when user storage is full", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    mockIsUserStorageFull.mockResolvedValueOnce(true);

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        chatId: "11111111-1111-4111-8111-111111111111",
        userMessageId: "22222222-2222-4222-8222-222222222222",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(507);
    expect(await res.json()).toEqual({
      error: "Storage limit reached. Free up space in Settings > Storage.",
      code: "STORAGE_LIMIT_EXCEEDED",
    });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("exports correct Next.js route segment configuration", () => {
    expect(maxDuration).toBe(60);
    expect(runtime).toBe("nodejs");
    expect(dynamic).toBe("force-dynamic");
  });
});
