import { describe, expect, it, vi, beforeEach } from "vitest";

const requireSessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: requireSessionMock,
}));

const dbSelectMock = vi.hoisted(() => vi.fn());
const dbDeleteMock = vi.hoisted(() => vi.fn());
vi.mock("@/drizzle/db", () => ({
  db: {
    select: dbSelectMock,
    delete: dbDeleteMock,
    query: {
      mcpOAuthCredential: {
        findFirst: vi.fn(),
      },
    },
  },
}));

const mcpAuthMock = vi.hoisted(() => vi.fn());
vi.mock("@ai-sdk/mcp", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    auth: mcpAuthMock,
  };
});

const deleteMcpOAuthCredentialMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/oauth/mcp-oauth-credentials", () => ({
  deleteMcpOAuthCredential: deleteMcpOAuthCredentialMock,
  getMcpOAuthCredential: vi.fn(),
  saveMcpOAuthCredential: vi.fn(),
}));

import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { initiateMcpOAuth } from "@/actions/mcp-servers/initiate-mcp-oauth";
import { disconnectMcpOAuth } from "@/actions/mcp-servers/disconnect-mcp-oauth";

const SRV_UUID_1 = "11111111-1111-4111-8111-111111111111";
const MISSING_SRV_UUID = "99999999-9999-4999-8999-999999999999";

describe("MCP OAuth Server Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSessionMock.mockResolvedValue({ user: { id: "user-1" } });
  });

  describe("initiateMcpOAuth", () => {
    it("returns error when serverId is empty", async () => {
      const res = await initiateMcpOAuth({ serverId: "" });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toContain("Server ID is required");
      }
    });

    it("returns fallback error message when schema issues have no message", async () => {
      // Pass an invalid property to trigger issue without custom message
      const res = await initiateMcpOAuth({} as any);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toBeDefined();
      }
    });

    it("returns error when serverId is not a valid UUID", async () => {
      const res = await initiateMcpOAuth({ serverId: "not-a-uuid" });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("INVALID_INPUT");
      }
    });

    it("returns NOT_FOUND when server is not found", async () => {
      dbSelectMock
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        });

      const res = await initiateMcpOAuth({ serverId: MISSING_SRV_UUID });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toBe("MCP Server not found");
      }
    });

    it("returns authorizationUrl on REDIRECT response", async () => {
      const serverRow = {
        id: SRV_UUID_1,
        userId: "user-1",
        name: "OAuth Server",
        url: "https://example.com/sse",
        authType: "oauth",
        enabled: true,
      };

      dbSelectMock
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([serverRow])),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        });

      mcpAuthMock.mockImplementationOnce(async (provider: any) => {
        await provider.redirectToAuthorization(
          new URL("https://auth.example.com/oauth/authorize?state=123"),
        );
        return "REDIRECT";
      });

      const res = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.authorizationUrl).toContain("https://auth.example.com/oauth/authorize");
      }
    });

    it("returns alreadyAuthorized when token exchange is already valid", async () => {
      const serverRow = {
        id: "srv-1",
        userId: "user-1",
        name: "OAuth Server",
        url: "https://example.com/sse",
        authType: "oauth",
        enabled: true,
      };

      dbSelectMock
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([serverRow])),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        });

      mcpAuthMock.mockResolvedValueOnce("AUTHORIZED");

      const res = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.alreadyAuthorized).toBe(true);
      }
    });

    it("returns error when redirect does not produce authorization URL", async () => {
      const serverRow = {
        id: "srv-1",
        userId: "user-1",
        name: "OAuth Server",
        url: "https://example.com/sse",
        authType: "oauth",
        enabled: true,
      };

      dbSelectMock
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([serverRow])),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        });

      mcpAuthMock.mockResolvedValueOnce("REDIRECT");

      const res = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toContain("Failed to generate OAuth authorization URL");
      }
    });

    it("sanitizes unexpected Error behind ref when mcpAuth throws", async () => {
      const serverRow = {
        id: SRV_UUID_1,
        userId: "user-1",
        name: "OAuth Server",
        url: "https://example.com/sse",
        authType: "oauth",
        enabled: true,
      };

      dbSelectMock
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([serverRow])),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        });

      const errWithoutStack = new Error("Internal secret detail");
      errWithoutStack.stack = undefined;
      mcpAuthMock.mockRejectedValueOnce(errWithoutStack);

      const res = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toBe("Failed to initiate OAuth flow");
        expect(res.error.ref).toBeDefined();
      }
    });

    it("returns error when mcpAuth throws a non-Error object", async () => {
      const serverRow = {
        id: SRV_UUID_1,
        userId: "user-1",
        name: "OAuth Server",
        url: "https://example.com/sse",
        authType: "oauth",
        enabled: true,
      };

      dbSelectMock
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([serverRow])),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        });

      mcpAuthMock.mockRejectedValueOnce("String error reason");

      const res = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toBe("Failed to initiate OAuth flow");
      }
    });

    it("propagates AppException error directly from mcpAuth", async () => {
      const serverRow = {
        id: SRV_UUID_1,
        userId: "user-1",
        name: "OAuth Server",
        url: "https://example.com/sse",
        authType: "oauth",
        enabled: true,
      };
      dbSelectMock
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([serverRow])),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        });

      mcpAuthMock.mockRejectedValueOnce(
        new AppException({ code: ERROR_CODE.FORBIDDEN, message: "Blocked SSRF" }),
      );

      const res = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
        expect(res.error.message).toBe("Blocked SSRF");
      }
    });

    it("returns FORBIDDEN when server is disabled", async () => {
      dbSelectMock
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(
              Promise.resolve([
                {
                  id: SRV_UUID_1,
                  userId: "user-1",
                  name: "Disabled",
                  url: "https://example.com/sse",
                  authType: "oauth",
                  enabled: false,
                },
              ]),
            ),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue(Promise.resolve([])),
          }),
        });

      const res = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
        expect(res.error.message).toBe("MCP server is disabled");
      }
    });
  });

  describe("disconnectMcpOAuth", () => {
    it("returns error when serverId is invalid", async () => {
      const res = await disconnectMcpOAuth({ serverId: "" });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toContain("Server ID is required");
      }
    });

    it("returns fallback error message when schema issues have no message", async () => {
      const res = await disconnectMcpOAuth({} as any);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toBeDefined();
      }
    });

    it("deletes credential and returns success", async () => {
      const res = await disconnectMcpOAuth({ serverId: "srv-1" });
      expect(res.ok).toBe(true);
      expect(deleteMcpOAuthCredentialMock).toHaveBeenCalledWith(
        expect.anything(),
        {
          userId: "user-1",
          serverId: "srv-1",
        },
      );
    });
  });

  it("returns PROVIDER_KEY_CORRUPTED when initiateMcpOAuth encounters corrupted credentials", async () => {
    const { ProviderKeyCorruptedError } = await import(
      "@/lib/error/provider-key-corrupted-error"
    );
    const serverRow = {
      id: SRV_UUID_1,
      userId: "user-1",
      name: "OAuth Server",
      url: "https://example.com/sse",
      authType: "oauth",
      enabled: true,
    };
    const mockRowSelect = () => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([serverRow]),
      }),
    });

    dbSelectMock
      .mockReturnValueOnce(mockRowSelect())
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) }),
      });
    mcpAuthMock.mockRejectedValueOnce(new ProviderKeyCorruptedError());
    const res = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("PROVIDER_KEY_CORRUPTED");

    const configMod = await import("@/lib/mcp/mcp-server-row-to-config");
    dbSelectMock
      .mockReturnValueOnce(mockRowSelect())
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) }),
      });
    const spy1 = vi
      .spyOn(configMod, "mcpServerRowToConfig")
      .mockImplementationOnce(() => {
        throw new ProviderKeyCorruptedError();
      });
    const configCorrupt = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
    spy1.mockRestore();
    expect(configCorrupt.ok).toBe(false);
    if (!configCorrupt.ok) {
      expect(configCorrupt.error.code).toBe("PROVIDER_KEY_CORRUPTED");
    }

    dbSelectMock
      .mockReturnValueOnce(mockRowSelect())
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) }),
      });
    const spy2 = vi
      .spyOn(configMod, "mcpServerRowToConfig")
      .mockImplementationOnce(() => {
        throw new Error("unexpected config error");
      });
    const configUnexpected = await initiateMcpOAuth({ serverId: SRV_UUID_1 });
    spy2.mockRestore();
    expect(configUnexpected.ok).toBe(false);
    if (!configUnexpected.ok) {
      expect(configUnexpected.error.code).toBe("INTERNAL");
    }
  });
});
