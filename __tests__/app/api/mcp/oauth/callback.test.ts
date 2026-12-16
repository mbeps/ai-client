import { describe, expect, it, vi, beforeEach } from "vitest";

const getSessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/auth", () => ({
  auth: {
    api: {
      getSession: getSessionMock,
    },
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

const getMcpOAuthCredentialByStateMock = vi.hoisted(() => vi.fn());
const saveMcpOAuthCredentialMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
);
vi.mock("@/lib/mcp/oauth/mcp-oauth-credentials", () => ({
  claimMcpOAuthCredentialByState: getMcpOAuthCredentialByStateMock,
  saveMcpOAuthCredential: saveMcpOAuthCredentialMock,
}));

const mcpAuthMock = vi.hoisted(() => vi.fn());
vi.mock("@ai-sdk/mcp", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    auth: mcpAuthMock,
  };
});

const dbMock = vi.hoisted(() => {
  const query = {
    mcpServer: {
      findFirst: vi.fn(),
    },
    userMcpServerInstall: {
      findFirst: vi.fn(),
    },
  };
  return {
    query,
    select: vi.fn(() => ({
      from: vi.fn((table: { id?: unknown }) => ({
        where: vi.fn(async () => {
          const isInstall = "serverId" in table;
          const row = isInstall
            ? await query.userMcpServerInstall.findFirst()
            : await query.mcpServer.findFirst();
          return row ? [row] : [];
        }),
      })),
    })),
  };
});
vi.mock("@/drizzle/db", () => ({ db: dbMock }));

import { GET } from "@/app/api/mcp/oauth/callback/route";

describe("GET /api/mcp/oauth/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to error=unauthorized when session is missing", async () => {
    getSessionMock.mockResolvedValueOnce(null);
    const req = new Request("http://localhost:3000/api/mcp/oauth/callback?code=123&state=abc");
    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=unauthorized");
  });

  it("redirects to error=oauth_rejected when error param is present", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    const req = new Request("http://localhost:3000/api/mcp/oauth/callback?error=access_denied&error_description=User%20denied");
    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=oauth_rejected");
  });

  it("redirects to error=missing_params when code or state is absent", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    const req = new Request("http://localhost:3000/api/mcp/oauth/callback");
    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=missing_params");
  });

  it("redirects to error=invalid_or_expired_state when state lookup fails", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce(null);

    const req = new Request("http://localhost:3000/api/mcp/oauth/callback?code=c1&state=s1");
    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=invalid_or_expired_state");
  });

  it("passes session.user.id to claimMcpOAuthCredentialByState and redirects on null", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce(null);

    const req = new Request("http://localhost:3000/api/mcp/oauth/callback?code=c1&state=s1");
    const res = await GET(req);

    expect(getMcpOAuthCredentialByStateMock).toHaveBeenCalledWith(
      expect.anything(),
      "s1",
      "user-1",
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=invalid_or_expired_state");
  });

  it("redirects to error=server_not_found when server row does not exist", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce({
      userId: "user-1",
      serverId: "srv-missing",
    });
    dbMock.query.mcpServer.findFirst.mockResolvedValueOnce(null);

    const req = new Request("http://localhost:3000/api/mcp/oauth/callback?code=c1&state=s1");
    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=server_not_found");
  });

  it("successfully performs token exchange and redirects with oauth=connected", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce({
      userId: "user-1",
      serverId: "srv-1",
    });
    dbMock.query.mcpServer.findFirst.mockResolvedValueOnce({
      id: "srv-1",
      userId: "user-1",
      name: "OAuth Server",
      url: "https://example.com/mcp",
      authType: "oauth",
      enabled: true,
    });
    mcpAuthMock.mockResolvedValueOnce("AUTHORIZED");

    const req = new Request("http://localhost:3000/api/mcp/oauth/callback?code=c1&state=s1");
    const res = await GET(req);

    expect(mcpAuthMock).toHaveBeenCalled();
    expect(saveMcpOAuthCredentialMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        serverId: "srv-1",
        codeVerifier: null,
      }),
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/settings/connectors/srv-1?oauth=connected");
  });

  it("redirects to error=oauth_exchange_failed when token exchange throws", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce({
      userId: "user-1",
      serverId: "srv-1",
    });
    dbMock.query.mcpServer.findFirst.mockResolvedValueOnce({
      id: "srv-1",
      userId: "user-1",
      name: "OAuth Server",
      url: "https://example.com/mcp",
      authType: "oauth",
      enabled: true,
    });
    mcpAuthMock.mockRejectedValueOnce(new Error("Exchange error"));

    const req = new Request("http://localhost:3000/api/mcp/oauth/callback?code=c1&state=s1");
    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=oauth_exchange_failed");
  });

  it("merges credentials from userMcpServerInstall for installed servers", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce({
      userId: "user-1",
      serverId: "srv-installed",
    });
    dbMock.query.mcpServer.findFirst.mockResolvedValueOnce({
      id: "srv-installed",
      userId: "owner-1",
      name: "Public Server",
      url: "https://example.com/mcp",
      authType: "oauth",
      enabled: true,
      isPublic: true,
      oauthClientId: null,
      oauthClientSecret: null,
    });
    dbMock.query.userMcpServerInstall.findFirst.mockResolvedValueOnce({
      id: "inst-1",
      enabled: true,
      oauthClientId: "install-client-id",
      oauthClientSecret: "install-client-secret",
    });
    mcpAuthMock.mockResolvedValueOnce("AUTHORIZED");

    const req = new Request(
      "http://localhost:3000/api/mcp/oauth/callback?code=c1&state=s1",
    );
    const res = await GET(req);

    expect(mcpAuthMock).toHaveBeenCalled();
    const passedProvider = mcpAuthMock.mock.calls[0][0];
    expect((passedProvider as any).server.oauthClientId).toBe(
      "install-client-id",
    );
    expect((passedProvider as any).server.oauthClientSecret).toBe(
      "install-client-secret",
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain(
      "/settings/connectors/srv-installed?oauth=connected",
    );
  });

  it("catches unexpected errors in outer try/catch and redirects cleanly", async () => {
    getSessionMock.mockRejectedValueOnce(new Error("Auth service down"));
    const req = new Request(
      "http://localhost:3000/api/mcp/oauth/callback?code=c1&state=s1",
    );
    const res = await GET(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=oauth_callback_failed");
  });

  it("caps and sanitizes reflected error_description", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    const longDesc = `${"x".repeat(300)}\r\n<script>alert(1)</script>`;
    const req = new Request(
      `http://localhost:3000/api/mcp/oauth/callback?error=access_denied&error_description=${encodeURIComponent(longDesc)}`,
    );
    const res = await GET(req);
    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    const parsed = new URL(location);
    const reflected = parsed.searchParams.get("error_description") ?? "";
    expect(reflected.length).toBeLessThanOrEqual(200);
    expect(reflected).not.toContain("\r");
    expect(reflected).not.toContain("\n");
  });

  it("sanitizes unsafe characters and falls back to the OAuth error", async () => {
    getSessionMock.mockResolvedValue({ user: { id: "user-1" } });
    for (const [query, expected] of [
      ["error=access_denied", "access_denied"],
      [`error=denied&error_description=${encodeURIComponent("bad\n<tag>")}`, "bad  tag"],
    ]) {
      const res = await GET(new Request(`http://localhost/api/mcp/oauth/callback?${query}`));
      expect(new URL(res.headers.get("location")!).searchParams.get("error_description")).toBe(expected);
    }
  });

  it("redirects when the target server is disabled", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce({ serverId: "srv-1" });
    dbMock.query.mcpServer.findFirst.mockResolvedValueOnce({
      id: "srv-1", userId: "user-1", enabled: false,
    });
    const res = await GET(new Request("http://localhost/api/mcp/oauth/callback?code=c1&state=s1"));
    expect(res.headers.get("location")).toContain("error=server_disabled");
  });

  it("handles unexpected non-Error failures", async () => {
    getSessionMock.mockRejectedValueOnce("offline");
    const res = await GET(new Request("http://localhost/api/mcp/oauth/callback"));
    expect(res.headers.get("location")).toContain("error=oauth_callback_failed");
  });

  it("handles unexpected errors without a stack", async () => {
    const error = new Error("offline");
    delete error.stack;
    getSessionMock.mockRejectedValueOnce(error);
    const res = await GET(new Request("http://localhost/api/mcp/oauth/callback"));
    expect(res.headers.get("location")).toContain("error=oauth_callback_failed");
  });

  it("handles token exchange errors without a stack", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce({ serverId: "srv-1" });
    dbMock.query.mcpServer.findFirst.mockResolvedValueOnce({
      id: "srv-1", userId: "user-1", name: "Server", url: "https://example.com/mcp", authType: "oauth", enabled: true,
    });
    const error = new Error("exchange failed");
    delete error.stack;
    mcpAuthMock.mockRejectedValueOnce(error);
    const res = await GET(new Request("http://localhost/api/mcp/oauth/callback?code=c1&state=s1"));
    expect(res.headers.get("location")).toContain("error=oauth_exchange_failed");
  });

  it("handles exchange failures and cleanup failures independently", async () => {
    getSessionMock.mockResolvedValueOnce({ user: { id: "user-1" } });
    getMcpOAuthCredentialByStateMock.mockResolvedValueOnce({ serverId: "srv-1" });
    dbMock.query.mcpServer.findFirst.mockResolvedValueOnce({
      id: "srv-1", userId: "user-1", name: "Server", url: "https://example.com/mcp", authType: "oauth", enabled: true,
    });
    mcpAuthMock.mockRejectedValueOnce("exchange failed");
    saveMcpOAuthCredentialMock.mockRejectedValueOnce(new Error("cleanup failed"));
    const res = await GET(new Request("http://localhost/api/mcp/oauth/callback?code=c1&state=s1"));
    expect(res.headers.get("location")).toContain("error=oauth_exchange_failed");
  });
});
