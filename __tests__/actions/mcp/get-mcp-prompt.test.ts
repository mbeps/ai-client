vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "where"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const withMcpServerMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/with-mcp-server", () => ({
  withMcpServer: withMcpServerMock,
}));

const mcpServerRowToConfigMock = vi.hoisted(() =>
  vi.fn((row) => ({ id: row.id, name: row.name, headers: row.headers })),
);
vi.mock("@/lib/mcp/mcp-server-row-to-config", () => ({
  mcpServerRowToConfig: mcpServerRowToConfigMock,
}));

vi.mock("@/lib/mcp/with-timeout", () => ({
  withTimeout: vi.fn().mockImplementation((p) => p),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMcpPrompt } from "@/actions/mcp/get-mcp-prompt";

const SRV_UUID_1 = "11111111-1111-4111-8111-111111111111";
const SRV_UUID_PUB = "22222222-2222-4222-8222-222222222222";
const SRV_UUID_PRIV = "33333333-3333-4333-8333-333333333333";

describe("getMcpPrompt action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
  });

  it("rejects invalid serverId, empty/long promptName, and >50 args", async () => {
    const badId = await getMcpPrompt("not-a-uuid", "my-prompt");
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.error.code).toBe("INVALID_INPUT");

    const badPrompt = await getMcpPrompt(SRV_UUID_1, "");
    expect(badPrompt.ok).toBe(false);
    if (!badPrompt.ok) expect(badPrompt.error.code).toBe("INVALID_INPUT");

    const tooManyArgs = Object.fromEntries(
      Array.from({ length: 51 }, (_, i) => [`k${i}`, "v"]),
    );
    const badArgs = await getMcpPrompt(SRV_UUID_1, "my-prompt", tooManyArgs);
    expect(badArgs.ok).toBe(false);
    if (!badArgs.ok) expect(badArgs.error.code).toBe("INVALID_INPUT");
  });

  it("throws error if MCP server record is not found", async () => {
    chainable.where
      .mockResolvedValueOnce([]) // server query
      .mockResolvedValueOnce([]); // install query

    const res = await getMcpPrompt(SRV_UUID_1, "my-prompt");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("throws Not Found if server is public but user has not installed it", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-pub", userId: "other-user", isPublic: true, enabled: true },
      ])
      .mockResolvedValueOnce([]); // install not found

    const res = await getMcpPrompt(SRV_UUID_PUB, "my-prompt");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("throws Not Found if server is private and owned by another user", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-priv", userId: "other-user", isPublic: false, enabled: true },
      ])
      .mockResolvedValueOnce([]);

    const res = await getMcpPrompt(SRV_UUID_PRIV, "my-prompt");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("throws MCP server is disabled if user-owned server is disabled", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-1", userId: "user-1", enabled: false, name: "Test Server" },
      ])
      .mockResolvedValueOnce([]);

    const res = await getMcpPrompt(SRV_UUID_1, "my-prompt");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("MCP server is disabled");
    }
  });

  it("throws MCP server is disabled if installed public server has install disabled", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-pub", userId: "other-user", isPublic: true, enabled: true },
      ])
      .mockResolvedValueOnce([
        { enabled: false, headers: null },
      ]);

    const res = await getMcpPrompt(SRV_UUID_PUB, "my-prompt");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("MCP server is disabled");
    }
  });

  it("throws MCP server is disabled if installed public server itself is disabled", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-pub", userId: "other-user", isPublic: true, enabled: false },
      ])
      .mockResolvedValueOnce([
        { enabled: true, headers: null },
      ]);

    const res = await getMcpPrompt(SRV_UUID_PUB, "my-prompt");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("MCP server is disabled");
    }
  });

  it("connects to MCP client and returns retrieved prompt for owned server", async () => {
    chainable.where
      .mockResolvedValueOnce([
        {
          id: "srv-1",
          userId: "user-1",
          enabled: true,
          name: "Test Server",
          transport: "sse",
          url: "http://localhost",
          isPublic: false,
          headers: "owner-headers",
        },
      ])
      .mockResolvedValueOnce([]);

    const mockPromptResult = { messages: [{ role: "user", content: { type: "text", text: "hello" } }] };
    withMcpServerMock.mockImplementation(async (_, cb) => {
      const mockClient = {
        getPrompt: vi.fn().mockResolvedValue(mockPromptResult),
      };
      return cb(mockClient);
    });

    const res = await getMcpPrompt(SRV_UUID_1, "my-prompt", { arg1: "val" });
    expect(res).toEqual({ ok: true, value: mockPromptResult });
    expect(mcpServerRowToConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: "owner-headers",
      }),
      "user-1",
    );
  });

  it("connects with subscriber headers for installed public server", async () => {
    chainable.where
      .mockResolvedValueOnce([
        {
          id: "srv-pub",
          userId: "other-user",
          enabled: true,
          name: "Public Server",
          transport: "sse",
          url: "http://localhost",
          isPublic: true,
          headers: "author-secret-headers",
        },
      ])
      .mockResolvedValueOnce([
        { enabled: true, headers: "subscriber-headers" },
      ]);

    const mockPromptResult = { messages: [{ role: "user", content: { type: "text", text: "hello" } }] };
    withMcpServerMock.mockImplementation(async (_, cb) => {
      const mockClient = {
        getPrompt: vi.fn().mockResolvedValue(mockPromptResult),
      };
      return cb(mockClient);
    });

    const res = await getMcpPrompt(SRV_UUID_PUB, "my-prompt");
    expect(res).toEqual({ ok: true, value: mockPromptResult });
    expect(mcpServerRowToConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: "subscriber-headers",
      }),
      "user-1",
    );
  });

  it("connects with null headers for installed public server when subscriber configured no headers", async () => {
    chainable.where
      .mockResolvedValueOnce([
        {
          id: "srv-pub-null",
          userId: "other-user",
          enabled: true,
          name: "Public Server",
          transport: "sse",
          url: "http://localhost",
          isPublic: true,
          headers: "author-secret-headers",
        },
      ])
      .mockResolvedValueOnce([
        { enabled: true, headers: null },
      ]);

    const mockPromptResult = { messages: [{ role: "user", content: { type: "text", text: "hello" } }] };
    withMcpServerMock.mockImplementation(async (_, cb) => {
      const mockClient = {
        getPrompt: vi.fn().mockResolvedValue(mockPromptResult),
      };
      return cb(mockClient);
    });

    const res = await getMcpPrompt(SRV_UUID_PUB, "my-prompt");
    expect(res).toEqual({ ok: true, value: mockPromptResult });
    expect(mcpServerRowToConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: null,
      }),
      "user-1",
    );
  });

  it("handles error during prompt retrieval inside withMcpServer callback (Error and non-Error)", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-1", userId: "user-1", enabled: true, name: "Test Server", transport: "sse", url: "http://localhost" },
      ])
      .mockResolvedValueOnce([]);

    withMcpServerMock.mockImplementation(async (_, cb) => {
      const mockClient = {
        getPrompt: vi.fn().mockRejectedValue(new Error("Prompt not found")),
      };
      return cb(mockClient);
    });

    const res1 = await getMcpPrompt(SRV_UUID_1, "my-prompt");
    expect(res1.ok).toBe(false);

    // Non-error throw inside callback
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-1", userId: "user-1", enabled: true, name: "Test Server", transport: "sse", url: "http://localhost" },
      ])
      .mockResolvedValueOnce([]);
    withMcpServerMock.mockImplementation(async (_, cb) => {
      const mockClient = {
        getPrompt: vi.fn().mockRejectedValue("String error inside client"),
      };
      return cb(mockClient);
    });
    const res2 = await getMcpPrompt(SRV_UUID_1, "my-prompt");
    expect(res2.ok).toBe(false);
  });

  it("returns an upstream failure when the MCP prompt request times out", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-1", userId: "user-1", enabled: true, name: "Test Server", transport: "sse", url: "http://localhost" },
      ])
      .mockResolvedValueOnce([]);
    withMcpServerMock.mockRejectedValueOnce(
      new DOMException("Request timed out", "TimeoutError"),
    );

    await expect(getMcpPrompt(SRV_UUID_1, "my-prompt")).resolves.toMatchObject({
      ok: false,
      error: {
        code: "UPSTREAM_HTTP",
        message: "MCP prompt request timed out",
      },
    });
  });

  it("handles outer connection error when withMcpServer itself fails", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-1", userId: "user-1", enabled: true, name: "Test Server", transport: "sse", url: "http://localhost" },
      ])
      .mockResolvedValueOnce([]);

    withMcpServerMock.mockRejectedValueOnce(new Error("Connection refused"));

    const res1 = await getMcpPrompt(SRV_UUID_1, "my-prompt");
    expect(res1.ok).toBe(false);

    // Outer non-error throw
    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-1", userId: "user-1", enabled: true, name: "Test Server", transport: "sse", url: "http://localhost" },
      ])
      .mockResolvedValueOnce([]);
    withMcpServerMock.mockRejectedValueOnce("Outer string error");
    const res2 = await getMcpPrompt(SRV_UUID_1, "my-prompt");
    expect(res2.ok).toBe(false);
  });

  it("converts AppException and ProviderKeyCorruptedError to fail results", async () => {
    const { AppException } = await import("@/lib/error/app-exception");
    const { ERROR_CODE } = await import("@/lib/error/error-code");
    const { ProviderKeyCorruptedError } = await import(
      "@/lib/error/provider-key-corrupted-error"
    );

    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-1", userId: "user-1", enabled: true, name: "Test Server", transport: "sse", url: "http://localhost" },
      ])
      .mockResolvedValueOnce([]);
    withMcpServerMock.mockRejectedValueOnce(
      new AppException({ code: ERROR_CODE.FORBIDDEN, message: "Blocked" }),
    );
    const appRes = await getMcpPrompt(SRV_UUID_1, "my-prompt");
    expect(appRes).toEqual({
      ok: false,
      error: { code: ERROR_CODE.FORBIDDEN, message: "Blocked" },
    });

    chainable.where
      .mockResolvedValueOnce([
        { id: "srv-1", userId: "user-1", enabled: true, name: "Test Server", transport: "sse", url: "http://localhost" },
      ])
      .mockResolvedValueOnce([]);
    mcpServerRowToConfigMock.mockImplementationOnce(() => {
      throw new ProviderKeyCorruptedError();
    });
    const corruptRes = await getMcpPrompt(SRV_UUID_1, "my-prompt");
    expect(corruptRes.ok).toBe(false);
    if (!corruptRes.ok) {
      expect(corruptRes.error.code).toBe(ERROR_CODE.PROVIDER_KEY_CORRUPTED);
    }
  });
});
