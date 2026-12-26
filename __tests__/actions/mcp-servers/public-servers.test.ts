import { beforeEach, describe, expect, it, vi } from "vitest";

// ── env mock ─────────────────────────────────────────────────────────────────
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    ENCRYPTION_SECRET: "test-encryption-secret-12345678",
    NODE_ENV: "test",
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue({}) }));

// ── chainable DB mock ─────────────────────────────────────────────────────────
const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "innerJoin",
    "leftJoin",
    "limit",
    "for",
    "insert",
    "values",
    "update",
    "set",
    "delete",
    "onConflictDoNothing",
  ]) {
    c[m] = vi.fn();
  }
  c.where = vi.fn().mockImplementation(() => c);
  c.orderBy = vi.fn().mockImplementation(() => c);
  c.returning = vi.fn();
  c.transaction = vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn(c));
  c.then = (onFulfilled: any) => Promise.resolve([]).then(onFulfilled);

  for (const m of [
    "select",
    "from",
    "innerJoin",
    "leftJoin",
    "limit",
    "for",
    "insert",
    "values",
    "update",
    "set",
    "delete",
    "onConflictDoNothing",
  ]) {
    c[m].mockImplementation(() => c);
  }
  c.orderBy.mockResolvedValue([]);
  c.returning.mockResolvedValue([]);
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

import { decrypt } from "@/lib/encryption/decrypt";
import { addPublicServer } from "@/actions/mcp-servers/add-public-server";
import { listMcpServers } from "@/actions/mcp-servers/list-mcp-servers";
import { listPublicMcpServers } from "@/actions/mcp-servers/list-public-mcp-servers";
import { toggleMcpServerPublic } from "@/actions/mcp-servers/toggle-mcp-server-public";
import { updateInstalledServerHeaders } from "@/actions/mcp-servers/update-installed-server-headers";
import { requireSession } from "@/lib/auth/require-session";

const PUB_SRV_UUID = "44444444-4444-4444-8444-444444444444";
const MISSING_PUB_UUID = "99999999-9999-4999-8999-999999999999";

const MOCK_PUBLIC_SERVER = {
  id: PUB_SRV_UUID,
  userId: "author-user-2",
  name: "Community Tool",
  url: "https://mcp.community.com/sse",
  headers: '{"secret": "author-key"}',
  enabled: true,
  isPublic: true,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
};

beforeEach(() => {
  vi.clearAllMocks();
  chainable.select.mockReturnValue(chainable);
  chainable.from.mockReturnValue(chainable);
  chainable.innerJoin.mockReturnValue(chainable);
  chainable.limit.mockImplementation(() => chainable);
  chainable.for.mockResolvedValue([]);
  chainable.where.mockImplementation(() => chainable);
  chainable.orderBy.mockImplementation(() => Promise.resolve([]));
  chainable.returning.mockResolvedValue([]);
  chainable.insert.mockReturnValue(chainable);
  chainable.values.mockReturnValue(chainable);
  chainable.update.mockReturnValue(chainable);
  chainable.set.mockReturnValue(chainable);
  chainable.delete.mockReturnValue(chainable);
  chainable.onConflictDoNothing.mockReturnValue(chainable);
  chainable.transaction.mockImplementation(
    async (fn: (tx: any) => Promise<unknown>) => fn(chainable),
  );
  chainable.then = (onFulfilled: any) => Promise.resolve([]).then(onFulfilled);

  vi.mocked(requireSession).mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: {
      id: "session-1",
      token: "tok",
      userId: "user-1",
      expiresAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: null,
      userAgent: null,
    },
  } as Awaited<ReturnType<typeof requireSession>>);
});

describe("addPublicServer", () => {
  it("installs a public MCP server referencing userMcpServerInstall without cloning mcpServer and encrypts headers", async () => {
    // 1. Return public server
    chainable.where
      .mockImplementationOnce(() => Promise.resolve([MOCK_PUBLIC_SERVER]))
      // 2. Check existing install -> not found
      .mockImplementationOnce(() => Promise.resolve([]));

    chainable.returning.mockResolvedValueOnce([{ id: "install-123" }]);

    const result = await addPublicServer(PUB_SRV_UUID, '{"Auth": "sub-key"}');

    expect(result).toEqual({ ok: true, value: "install-123" });
    expect(chainable.insert).toHaveBeenCalledTimes(1);
    const passedValues = chainable.values.mock.calls[0][0];
    expect(passedValues.userId).toBe("user-1");
    expect(passedValues.serverId).toBe(PUB_SRV_UUID);
    expect(decrypt(passedValues.headers)).toBe('{"Auth": "sub-key"}');
    expect(passedValues.enabled).toBe(true);
  });

  it("rejects invalid UUID and invalid headers JSON in addPublicServer", async () => {
    const badId = await addPublicServer("not-a-uuid");
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.error.code).toBe("INVALID_INPUT");

    const badHeaders = await addPublicServer(PUB_SRV_UUID, "not-json");
    expect(badHeaders.ok).toBe(false);
    if (!badHeaders.ok) expect(badHeaders.error.code).toBe("INVALID_INPUT");
  });

  it("throws error if user attempts to install their own public server", async () => {
    chainable.where.mockImplementationOnce(() =>
      Promise.resolve([{ ...MOCK_PUBLIC_SERVER, userId: "user-1" }]),
    );

    const res = await addPublicServer(PUB_SRV_UUID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("You already own this server in your personal list.");
    }
  });

  it("returns existing install id if already installed", async () => {
    chainable.where
      .mockImplementationOnce(() => Promise.resolve([MOCK_PUBLIC_SERVER]))
      .mockImplementationOnce(() => Promise.resolve([{ id: "existing-install-1" }]));

    const result = await addPublicServer(PUB_SRV_UUID);
    expect(result).toEqual({ ok: true, value: "existing-install-1" });
    expect(chainable.insert).not.toHaveBeenCalled();
  });

  it("throws if public server is not found or not enabled", async () => {
    chainable.where.mockImplementationOnce(() => Promise.resolve([]));
    const res = await addPublicServer(MISSING_PUB_UUID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe(
        "The requested public server was not found or is currently unavailable.",
      );
    }
  });

  it("installs without headers when headers param is empty/whitespace", async () => {
    chainable.where
      .mockImplementationOnce(() => Promise.resolve([MOCK_PUBLIC_SERVER]))
      .mockImplementationOnce(() => Promise.resolve([]));

    chainable.returning.mockResolvedValueOnce([{ id: "install-no-hdr" }]);

    const result = await addPublicServer(PUB_SRV_UUID, "   ");
    expect(result).toEqual({ ok: true, value: "install-no-hdr" });
    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: null,
      }),
    );
  });

  it("rejects addPublicServer when user reaches MAX_MCP_SERVERS_PER_USER (50)", async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ id: `id-${i}` }));
    chainable.where
      .mockImplementationOnce(() => Promise.resolve([MOCK_PUBLIC_SERVER]))
      .mockImplementationOnce(() => Promise.resolve([]))
      .mockImplementationOnce(() => Promise.resolve(fifty))
      .mockImplementationOnce(() => Promise.resolve([]));

    const res = await addPublicServer(PUB_SRV_UUID);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("INVALID_INPUT");
  });

  it("returns existing install ID on concurrent insert conflict (onConflictDoNothing)", async () => {
    chainable.where
      .mockImplementationOnce(() => Promise.resolve([MOCK_PUBLIC_SERVER]))
      .mockImplementationOnce(() => Promise.resolve([]))
      .mockImplementationOnce(() => Promise.resolve([]))
      .mockImplementationOnce(() => Promise.resolve([]))
      .mockImplementationOnce(() => Promise.resolve([{ id: "race-install-id" }]));

    chainable.returning.mockResolvedValueOnce([]);

    const res = await addPublicServer(PUB_SRV_UUID);
    expect(res).toEqual({ ok: true, value: "race-install-id" });
  });
});

const VALID_SERVER_UUID = "11111111-1111-4111-8111-111111111111";

describe("updateInstalledServerHeaders", () => {
  it("updates subscriber headers for user_mcp_server_install and encrypts them", async () => {
    chainable.for.mockResolvedValueOnce([
      { installId: "install-1", serverId: VALID_SERVER_UUID },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: "install-1" }]);
    const res = await updateInstalledServerHeaders(VALID_SERVER_UUID, '{"token": "xyz"}');
    expect(res.ok).toBe(true);
    expect(chainable.update).toHaveBeenCalledTimes(1);
    const passedSet = chainable.set.mock.calls[0][0];
    expect(decrypt(passedSet.headers)).toBe('{"token": "xyz"}');
  });

  it("preserves existing headers when empty/whitespace and clearHeaders is false", async () => {
    const res = await updateInstalledServerHeaders(VALID_SERVER_UUID, "   ");
    expect(res.ok).toBe(true);
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("sets headers to null when empty/whitespace and clearHeaders is true", async () => {
    chainable.for.mockResolvedValueOnce([
      { installId: "install-1", serverId: VALID_SERVER_UUID },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: "install-1", serverId: VALID_SERVER_UUID }]);
    const res = await updateInstalledServerHeaders(VALID_SERVER_UUID, "   ", true);
    expect(res.ok).toBe(true);
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: null,
      }),
    );
  });

  it("updates subscriber OAuth credentials and clears stale mcpOAuthCredential (UG-13)", async () => {
    chainable.for.mockResolvedValueOnce([
      { installId: "install-1", serverId: VALID_SERVER_UUID },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: "install-1", serverId: VALID_SERVER_UUID }]);
    const res = await updateInstalledServerHeaders(
      VALID_SERVER_UUID,
      undefined,
      false,
      { oauthClientId: "sub-cid", oauthClientSecret: "sub-secret" },
    );
    expect(res.ok).toBe(true);
    const passedSet = chainable.set.mock.calls[0][0];
    expect(passedSet.oauthClientId).toBe("sub-cid");
    expect(decrypt(passedSet.oauthClientSecret)).toBe("sub-secret");
    expect(chainable.delete).toHaveBeenCalled();
  });

  it("returns NOT_FOUND without mutating install or OAuth credentials when source server is private", async () => {
    chainable.for.mockResolvedValueOnce([]);
    const res = await updateInstalledServerHeaders(
      VALID_SERVER_UUID,
      '{"x":"1"}',
      false,
      { oauthClientId: "sub-cid", oauthClientSecret: "sub-secret" },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("NOT_FOUND");
    expect(chainable.update).not.toHaveBeenCalled();
    expect(chainable.delete).not.toHaveBeenCalled();
  });

  it("validates inputs, clears OAuth secret, and returns NOT_FOUND in updateInstalledServerHeaders", async () => {
    const badId = await updateInstalledServerHeaders("not-a-uuid");
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.error.code).toBe("INVALID_INPUT");

    const badHdr = await updateInstalledServerHeaders(VALID_SERVER_UUID, "not-json");
    expect(badHdr.ok).toBe(false);
    if (!badHdr.ok) expect(badHdr.error.code).toBe("INVALID_INPUT");

    const badOAuth = await updateInstalledServerHeaders(
      VALID_SERVER_UUID,
      undefined,
      false,
      { oauthClientId: "x".repeat(513) },
    );
    expect(badOAuth.ok).toBe(false);
    if (!badOAuth.ok) expect(badOAuth.error.code).toBe("INVALID_INPUT");

    chainable.for.mockResolvedValueOnce([
      { installId: "install-1", serverId: VALID_SERVER_UUID },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: "install-1", serverId: VALID_SERVER_UUID }]);
    const clearSecretRes = await updateInstalledServerHeaders(
      VALID_SERVER_UUID,
      undefined,
      false,
      { clearOAuthClientSecret: true },
    );
    expect(clearSecretRes.ok).toBe(true);
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ oauthClientSecret: null }),
    );

    chainable.for.mockResolvedValueOnce([
      { installId: "install-1", serverId: VALID_SERVER_UUID },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: "install-1", serverId: VALID_SERVER_UUID }]);
    const clearClientIdRes = await updateInstalledServerHeaders(
      VALID_SERVER_UUID,
      undefined,
      false,
      { oauthClientId: null, oauthClientSecret: null },
    );
    expect(clearClientIdRes.ok).toBe(true);
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ oauthClientId: null }),
    );

    chainable.for.mockResolvedValueOnce([
      { installId: "install-1", serverId: VALID_SERVER_UUID },
    ]);
    chainable.returning.mockResolvedValueOnce([]);
    const notFoundRes = await updateInstalledServerHeaders(
      VALID_SERVER_UUID,
      '{"x":"1"}',
    );
    expect(notFoundRes.ok).toBe(false);
    if (!notFoundRes.ok) expect(notFoundRes.error.code).toBe("NOT_FOUND");
  });
});

describe("toggleMcpServerPublic", () => {
  it("rejects invalid UUID", async () => {
    const res = await toggleMcpServerPublic("not-a-uuid");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("INVALID_INPUT");
  });

  it("prevents non-owners (e.g. subscriber of installed tool) from setting public", async () => {
    chainable.returning.mockResolvedValueOnce([]);
    const res = await toggleMcpServerPublic(PUB_SRV_UUID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("toggles and returns updated server for owner with redacted secrets", async () => {
    const updatedServer = { ...MOCK_PUBLIC_SERVER, isPublic: false };
    chainable.returning.mockResolvedValueOnce([updatedServer]);
    const result = await toggleMcpServerPublic(PUB_SRV_UUID);
    expect(result).toEqual({
      ok: true,
      value: {
        ...updatedServer,
        headers: "[REDACTED]",
        oauthClientSecret: null,
      },
    });
  });
});

describe("listMcpServers", () => {
  it("lists personal and installed servers merged and sorted by updatedAt descending with masked headers", async () => {
    const personalDate = new Date("2026-02-01");
    const installedDate = new Date("2026-03-01");

    const personalServer = {
      id: "pers-1",
      userId: "user-1",
      name: "Personal MCP",
      url: "http://localhost:8000",
      headers: "iv:auth:ciphertext-personal",
      enabled: true,
      isPublic: false,
      createdAt: new Date("2026-01-01"),
      updatedAt: personalDate,
    };

    const installedServer = {
      id: "inst-srv-1",
      userId: "author-user-2",
      name: "Installed MCP",
      url: "https://mcp.com",
      headers: "iv:auth:ciphertext-subscriber",
      enabled: true,
      isPublic: true,
      createdAt: new Date("2026-01-01"),
      updatedAt: installedDate,
      installId: "install-rec-1",
    };

    chainable.orderBy
      .mockResolvedValueOnce([personalServer])
      .mockResolvedValueOnce([installedServer]);

    const res = await listMcpServers();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const result = res.value;

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("inst-srv-1");
    expect(result[0].isInstalled).toBe(true);
    expect(result[0].headers).toBe("[REDACTED]");
    expect(result[1].id).toBe("pers-1");
    expect(result[1].isInstalled).toBe(false);
    expect(result[1].headers).toBe("[REDACTED]");
  });

  it("preserves null headers when server has no headers configured", async () => {
    const personalServer = {
      id: "pers-2",
      userId: "user-1",
      name: "No Headers MCP",
      url: "http://localhost:8000",
      headers: null,
      enabled: true,
      isPublic: false,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    };

    const installedServer = {
      id: "inst-srv-2",
      userId: "author-user-3",
      name: "Installed MCP No Headers",
      url: "https://mcp.com",
      headers: null,
      enabled: true,
      isPublic: true,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-02"),
      installId: "install-rec-2",
    };

    chainable.orderBy
      .mockResolvedValueOnce([personalServer])
      .mockResolvedValueOnce([installedServer]);

    const res = await listMcpServers();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const result = res.value;

    expect(result).toHaveLength(2);
    expect(result[0].headers).toBeNull();
    expect(result[1].headers).toBeNull();
  });

  it("handles active OAuth credentials and redacts oauthClientSecret", async () => {
    const personalServer = {
      id: "pers-oauth",
      userId: "user-1",
      name: "OAuth MCP",
      url: "http://localhost:8000",
      headers: null,
      oauthClientSecret: "secret-123",
      enabled: true,
      isPublic: false,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    };

    const installedServer = {
      id: "inst-srv-oauth",
      userId: "author-user-4",
      name: "Installed OAuth MCP",
      url: "https://mcp.com",
      headers: null,
      oauthClientId: "cid-1",
      oauthClientSecret: "secret-456",
      authType: "oauth",
      enabled: true,
      isPublic: true,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-02"),
      installId: "install-rec-oauth",
    };

    // First query: rawCreds where clause resolving array of credentials
    chainable.where.mockResolvedValueOnce([
      { serverId: "pers-oauth", accessToken: "token-abc" },
      { serverId: "other", accessToken: null },
    ]);
    chainable.orderBy
      .mockResolvedValueOnce([personalServer])
      .mockResolvedValueOnce([installedServer]);

    const res = await listMcpServers();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const result = res.value;

    expect(result).toHaveLength(2);
    const pers = result.find((s) => s.id === "pers-oauth");
    expect(pers?.oauthClientSecret).toBe("[REDACTED]");
    expect(pers?.oauthConnected).toBe(true);

    const inst = result.find((s) => s.id === "inst-srv-oauth");
    expect(inst?.oauthClientSecret).toBe("[REDACTED]");
    expect(inst?.oauthConnected).toBe(false);
  });

  it("propagates credential query failures instead of silently swallowing them", async () => {
    chainable.where.mockRejectedValueOnce(new Error("cred query failed"));
    chainable.orderBy.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const res = await listMcpServers();
    expect(res.ok).toBe(false);
  });
});

describe("listPublicMcpServers", () => {
  it("lists public servers marking whether they are already installed by the user", async () => {
    const publicServer1 = {
      id: "pub-1",
      userId: "author-1",
      name: "Public Tool 1",
      url: "https://tool1.com",
      authType: "none",
      oauthScope: null,
      enabled: true,
      isPublic: true,
      autoApprovedTools: [],
      blockedTools: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const publicServer2 = {
      id: "pub-2",
      userId: "author-2",
      name: "Public Tool 2",
      url: "https://tool2.com",
      authType: "oauth",
      oauthScope: "read",
      enabled: true,
      isPublic: true,
      autoApprovedTools: ["search"],
      blockedTools: ["delete"],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    chainable.where
      .mockImplementationOnce(() => chainable)
      .mockImplementationOnce(() => Promise.resolve([{ id: "inst-1", serverId: "pub-1" }]));
    chainable.orderBy.mockImplementationOnce(() => chainable);
    chainable.limit.mockResolvedValueOnce([publicServer1, publicServer2]);

    const res = await listPublicMcpServers();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const result = res.value;

    expect(chainable.orderBy).toHaveBeenCalledTimes(1);
    expect(chainable.limit).toHaveBeenCalledWith(200);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: "pub-1",
      authType: "none",
      isInstalled: true,
      installId: "inst-1",
      isPublic: true,
    });
    expect(result[1]).toMatchObject({
      id: "pub-2",
      authType: "oauth",
      oauthScope: "read",
      isInstalled: false,
      installId: undefined,
      isPublic: true,
    });
    expect("autoApprovedTools" in result[0]).toBe(false);
    expect("blockedTools" in result[0]).toBe(false);
    expect("oauthClientId" in result[0]).toBe(false);
    expect("oauthClientSecret" in result[0]).toBe(false);
    expect("headers" in result[0]).toBe(false);
  });
});



