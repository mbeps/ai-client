import { beforeEach, describe, expect, it, vi } from "vitest";
import { decrypt } from "@/lib/encryption/decrypt";

// Mock env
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

// Mock URL guard (async server-side SSRF check)
const mockIsBlockedUrl = vi.hoisted(() => vi.fn().mockResolvedValue(false));
vi.mock("@/lib/mcp/url-guard/is-blocked-url", () => ({
  isBlockedUrl: mockIsBlockedUrl,
}));

// Setup chainable DB mock
const chainable = vi.hoisted(() => {
  const c: any = {};
  for (const m of [
    "select",
    "from",
    "innerJoin",
    "where",
    "limit",
    "insert",
    "values",
    "update",
    "set",
    "delete",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.returning = vi.fn().mockResolvedValue([]);
  c.transaction = vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn(c));
  // Enable awaiting chainable directly for queries without .returning()
  c.then = (onFulfilled: any) => Promise.resolve([]).then(onFulfilled);
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const requireSessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: requireSessionMock,
}));

import { createMcpServer } from "@/actions/mcp-servers/create-mcp-server";
import { deleteMcpServer } from "@/actions/mcp-servers/delete-mcp-server";
import { toggleMcpServer } from "@/actions/mcp-servers/toggle-mcp-server";
import { toggleMcpServerAlwaysOn } from "@/actions/mcp-servers/toggle-mcp-server-always-on";
import { updateMcpServer } from "@/actions/mcp-servers/update-mcp-server";

const SRV_UUID_1 = "11111111-1111-4111-8111-111111111111";
const INST_UUID_1 = "22222222-2222-4222-8222-222222222222";
const SRC_UUID_1 = "33333333-3333-4333-8333-333333333333";
const MISSING_UUID = "99999999-9999-4999-8999-999999999999";

describe("mcp server personal actions", () => {
  const userId = "user-123";

  beforeEach(() => {
    vi.clearAllMocks();
    requireSessionMock.mockResolvedValue({
      user: { id: userId, name: "Test", email: "test@example.com" },
      session: { id: "sess-1" },
    });
    for (const m of [
      "select",
      "from",
      "innerJoin",
      "where",
      "limit",
      "insert",
      "values",
      "update",
      "set",
      "delete",
    ]) {
      chainable[m].mockImplementation(() => chainable);
    }
    chainable.returning.mockResolvedValue([]);
    chainable.transaction.mockImplementation(
      async (fn: (tx: any) => Promise<unknown>) => fn(chainable),
    );
    chainable.then = (onFulfilled: any) => Promise.resolve([]).then(onFulfilled);
  });

  describe("createMcpServer", () => {
    it("creates a new MCP server with mapped config and returns row", async () => {
      const inserted = {
        id: "srv-new",
        name: "My Server",
        url: "https://example.com/mcp",
        headers: 'encrypted-headers',
        isPublic: false,
        userId,
      };
      chainable.returning.mockResolvedValueOnce([inserted]);

      const result = await createMcpServer({
        name: "My Server",
        url: "https://example.com/mcp",
        headers: '{"auth":"token"}',
        isPublic: false,
      });

      expect(result).toEqual({
        ok: true,
        value: { ...inserted, headers: "[REDACTED]", oauthClientSecret: null },
      });
      expect(chainable.insert).toHaveBeenCalled();
      const passedValues = chainable.values.mock.calls[0][0];
      expect(decrypt(passedValues.headers)).toBe('{"auth":"token"}');
    });

    it("rejects creation when user reaches MAX_MCP_SERVERS_PER_USER (50)", async () => {
      const fiftyRows = Array.from({ length: 50 }, (_, i) => ({ id: `id-${i}` }));
      chainable.where.mockResolvedValueOnce(fiftyRows).mockResolvedValueOnce([]);

      const result = await createMcpServer({
        name: "Too Many",
        url: "https://example.com/mcp",
        isPublic: false,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
      expect(chainable.insert).not.toHaveBeenCalled();
    });
  });

  describe("deleteMcpServer", () => {
    it("returns 0 deleted count immediately for empty array", async () => {
      const result = await deleteMcpServer([]);
      expect(result).toEqual({ ok: true, value: { deletedCount: 0 } });
    });

    it("rejects invalid UUIDs", async () => {
      const result = await deleteMcpServer("not-a-uuid");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });

    it("deletes personal owned server and unbinds tool/workflow refs globally", async () => {
      chainable.returning
        .mockResolvedValueOnce([{ id: SRV_UUID_1 }]) // personal delete
        .mockResolvedValueOnce([]); // install delete

      const result = await deleteMcpServer(SRV_UUID_1);
      expect(result).toEqual({ ok: true, value: { deletedCount: 1 } });
      expect(chainable.update).toHaveBeenCalled();
    });

    it("deletes installed community server, cleans subscriber mcp_oauth_credential, and unbinds user-scoped refs", async () => {
      chainable.returning
        .mockResolvedValueOnce([]) // personal delete
        .mockResolvedValueOnce([{ id: INST_UUID_1, serverId: SRC_UUID_1 }]); // install delete

      const result = await deleteMcpServer(INST_UUID_1);
      expect(result).toEqual({ ok: true, value: { deletedCount: 1 } });
      expect(chainable.transaction).toHaveBeenCalledOnce();
      expect(chainable.delete).toHaveBeenCalledTimes(3);
      expect(chainable.update).toHaveBeenCalled();
    });

    it("throws Not Found when neither personal nor installed matches", async () => {
      chainable.returning
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      const res = await deleteMcpServer(MISSING_UUID);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toBe("Not Found");
      }
    });
  });

  describe("toggleMcpServer", () => {
    it("rejects invalid UUID", async () => {
      const res = await toggleMcpServer("not-a-uuid");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("INVALID_INPUT");
      }
      expect(chainable.update).not.toHaveBeenCalled();
    });

    it("toggles personal server when owned by user", async () => {
      const toggled = { id: SRV_UUID_1, enabled: false };
      chainable.returning.mockResolvedValueOnce([toggled]);

      const result = await toggleMcpServer(SRV_UUID_1);
      expect(result).toEqual({
        ok: true,
        value: {
          ...toggled,
          headers: null,
          oauthClientSecret: null,
          isInstalled: false,
        },
      });
    });

    it("toggles installed community server only when source server is public", async () => {
      const toggledInstall = {
        id: INST_UUID_1,
        serverId: SRC_UUID_1,
        headers: '{"tok":"sub"}',
        enabled: true,
        alwaysOn: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const sourceServer = {
        id: SRC_UUID_1,
        userId: "author-user",
        name: "Community Tool",
        url: "https://example.com/community",
      };

      chainable.returning
        .mockResolvedValueOnce([]) // personal update
        .mockResolvedValueOnce([toggledInstall]); // install update
      chainable.limit.mockResolvedValueOnce([
        { installId: INST_UUID_1, source: sourceServer },
      ]);

      const result = await toggleMcpServer(INST_UUID_1);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toMatchObject({
          id: SRC_UUID_1,
          name: "Community Tool",
          enabled: true,
          isInstalled: true,
          installId: INST_UUID_1,
          headers: "[REDACTED]",
        });
      }
    });

    it("returns Not Found without mutating install when source server is missing or private", async () => {
      chainable.returning.mockResolvedValueOnce([]);
      chainable.limit.mockResolvedValueOnce([]);

      const res = await toggleMcpServer(MISSING_UUID);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("NOT_FOUND");
        expect(res.error.message).toBe("Not Found");
      }
      expect(chainable.update).toHaveBeenCalledTimes(1);
    });

    it("returns Not Found when install update races and returns empty", async () => {
      chainable.returning
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);
      chainable.limit.mockResolvedValueOnce([
        { installId: INST_UUID_1, source: { id: SRC_UUID_1, userId: "a", name: "C", url: "https://x" } },
      ]);

      const res = await toggleMcpServer(INST_UUID_1);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("NOT_FOUND");
      }
    });
  });

  describe("toggleMcpServerAlwaysOn", () => {
    it("rejects invalid UUID", async () => {
      const res = await toggleMcpServerAlwaysOn("not-a-uuid");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("INVALID_INPUT");
      }
      expect(chainable.update).not.toHaveBeenCalled();
    });

    it("toggles an owned server and redacts its credentials", async () => {
      const toggled = {
        id: SRV_UUID_1,
        userId,
        headers: '{"authorization":"secret"}',
        oauthClientSecret: "secret",
        alwaysOn: true,
      };
      chainable.returning.mockResolvedValueOnce([toggled]);

      const result = await toggleMcpServerAlwaysOn(SRV_UUID_1);

      expect(result).toEqual({
        ok: true,
        value: {
          ...toggled,
          headers: "[REDACTED]",
          oauthClientSecret: "[REDACTED]",
          isInstalled: false,
        },
      });
      expect(chainable.update).toHaveBeenCalledTimes(1);
    });

    it("returns Not Found without mutating install when no public install matches", async () => {
      chainable.returning.mockResolvedValueOnce([]);
      chainable.limit.mockResolvedValueOnce([]);

      await expect(toggleMcpServerAlwaysOn(MISSING_UUID)).resolves.toEqual({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });
      expect(chainable.update).toHaveBeenCalledTimes(1);
    });

    it("returns Not Found when install update races and returns empty", async () => {
      chainable.returning.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      chainable.limit.mockResolvedValueOnce([
        { installId: INST_UUID_1, source: { id: SRC_UUID_1, userId: "pub", name: "C", url: "https://x" } },
      ]);

      await expect(toggleMcpServerAlwaysOn(INST_UUID_1)).resolves.toEqual({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });
    });

    it("toggles an installation and preserves optional tool selections", async () => {
      const toggledInstall = {
        id: INST_UUID_1,
        serverId: SRC_UUID_1,
        headers: null,
        enabled: true,
        alwaysOn: true,
        oauthClientId: null,
        oauthClientSecret: null,
        autoApprovedTools: null,
        blockedTools: undefined,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const sourceServer = {
        id: SRC_UUID_1,
        userId: "publisher",
        name: "Community Tool",
        url: "https://example.com/community",
        authType: "none",
        oauthScope: null,
      };
      chainable.returning
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([toggledInstall]);
      chainable.limit.mockResolvedValueOnce([
        { installId: INST_UUID_1, source: sourceServer },
      ]);

      const result = await toggleMcpServerAlwaysOn(INST_UUID_1);

      expect(result).toEqual({
        ok: true,
        value: {
          id: SRC_UUID_1,
          userId: "publisher",
          name: "Community Tool",
          url: "https://example.com/community",
          headers: null,
          enabled: true,
          alwaysOn: true,
          isPublic: false,
          authType: "none",
          oauthClientId: null,
          oauthClientSecret: null,
          oauthScope: null,
          autoApprovedTools: [],
          blockedTools: [],
          createdAt: toggledInstall.createdAt,
          updatedAt: toggledInstall.updatedAt,
          isInstalled: true,
          installId: INST_UUID_1,
        },
      });
    });

    it("returns configured auto-approved and blocked tools for an installation", async () => {
      const toggledInstall = {
        id: INST_UUID_1,
        serverId: SRC_UUID_1,
        enabled: true,
        alwaysOn: false,
        autoApprovedTools: ["read"],
        blockedTools: ["delete"],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      chainable.returning
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([toggledInstall]);
      chainable.limit.mockResolvedValueOnce([
        {
          installId: INST_UUID_1,
          source: { id: SRC_UUID_1, userId, name: "Community Tool", url: "https://example.com" },
        },
      ]);

      const result = await toggleMcpServerAlwaysOn(SRC_UUID_1);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toMatchObject({
          autoApprovedTools: ["read"],
          blockedTools: ["delete"],
          isInstalled: true,
        });
      }
    });
  });

  describe("updateMcpServer", () => {
    it("rejects invalid server UUID", async () => {
      const res = await updateMcpServer("not-a-uuid", {
        name: "Bad",
        url: "https://example.com/mcp",
        isPublic: false,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("INVALID_INPUT");
      }
    });

    it("updates MCP server with new config and encrypts headers", async () => {
      const existing = {
        id: SRV_UUID_1,
        url: "https://example.com/old",
        authType: "headers",
        oauthClientId: null,
        oauthClientSecret: null,
        oauthScope: null,
      };
      const updated = {
        id: SRV_UUID_1,
        name: "Updated",
        url: "https://example.com/new",
        headers: "encrypted-headers",
        isPublic: true,
      };
      chainable.where.mockResolvedValueOnce([existing]);
      chainable.returning.mockResolvedValueOnce([updated]);

      const result = await updateMcpServer(SRV_UUID_1, {
        name: "Updated",
        url: "https://example.com/new",
        headers: '{"auth":"new"}',
        isPublic: true,
      });

      expect(result).toEqual({
        ok: true,
        value: { ...updated, headers: "[REDACTED]", oauthClientSecret: null },
      });
      const passedSet = chainable.set.mock.calls[0][0];
      expect(decrypt(passedSet.headers)).toBe('{"auth":"new"}');
    });

    it("clears headers and deletes mcpOAuthCredential when switching headers -> oauth", async () => {
      const existing = {
        id: SRV_UUID_1,
        url: "https://example.com/mcp",
        authType: "headers",
        oauthClientId: null,
        oauthClientSecret: null,
        oauthScope: null,
      };
      const updated = {
        id: SRV_UUID_1,
        name: "OAuth Now",
        url: "https://example.com/mcp",
        authType: "oauth",
        headers: null,
        isPublic: false,
      };
      chainable.where.mockResolvedValueOnce([existing]);
      chainable.returning.mockResolvedValueOnce([updated]);

      const result = await updateMcpServer(SRV_UUID_1, {
        name: "OAuth Now",
        url: "https://example.com/mcp",
        authType: "oauth",
        isPublic: false,
      });

      expect(result.ok).toBe(true);
      expect(chainable.set).toHaveBeenCalledWith(
        expect.objectContaining({ headers: null }),
      );
      expect(chainable.delete).toHaveBeenCalled();
    });

    it("preserves headers when headers is empty string and authType is headers", async () => {
      const existing = {
        id: SRV_UUID_1,
        url: "https://example.com/new",
        authType: "headers",
        oauthClientId: null,
        oauthClientSecret: null,
        oauthScope: null,
      };
      const updated = {
        id: SRV_UUID_1,
        name: "Updated",
        url: "https://example.com/new",
        isPublic: false,
      };
      chainable.where.mockResolvedValueOnce([existing]);
      chainable.returning.mockResolvedValueOnce([updated]);

      const result = await updateMcpServer(SRV_UUID_1, {
        name: "Updated",
        url: "https://example.com/new",
        authType: "headers",
        headers: "",
        isPublic: false,
      });

      expect(result).toEqual({
        ok: true,
        value: { ...updated, headers: null, oauthClientSecret: null },
      });
      expect(chainable.set).toHaveBeenCalledWith(
        expect.not.objectContaining({ headers: expect.anything() }),
      );
    });

    it("preserves oauthClientSecret when oauthClientSecret is empty string", async () => {
      const existing = {
        id: SRV_UUID_1,
        url: "https://example.com/new",
        authType: "none",
        oauthClientId: null,
        oauthClientSecret: null,
        oauthScope: null,
      };
      const updated = {
        id: SRV_UUID_1,
        name: "Updated",
        url: "https://example.com/new",
        isPublic: false,
      };
      chainable.where.mockResolvedValueOnce([existing]);
      chainable.returning.mockResolvedValueOnce([updated]);

      const result = await updateMcpServer(SRV_UUID_1, {
        name: "Updated",
        url: "https://example.com/new",
        oauthClientSecret: "",
        isPublic: false,
      });

      expect(result).toEqual({
        ok: true,
        value: { ...updated, headers: null, oauthClientSecret: null },
      });
      expect(chainable.set).toHaveBeenCalledWith(
        expect.not.objectContaining({ oauthClientSecret: expect.anything() }),
      );
    });

    it("preserves oauthClientSecret when authType is oauth and secret is empty", async () => {
      const existing = {
        id: SRV_UUID_1,
        url: "https://example.com/new",
        authType: "oauth",
        oauthClientId: "cid-1",
        oauthClientSecret: "enc-secret",
        oauthScope: "read",
      };
      const updated = {
        id: SRV_UUID_1,
        name: "Updated",
        url: "https://example.com/new",
        authType: "oauth",
        oauthClientId: "cid-1",
        oauthClientSecret: "enc-secret",
        oauthScope: "read",
        isPublic: false,
      };
      chainable.where.mockResolvedValueOnce([existing]);
      chainable.returning.mockResolvedValueOnce([updated]);

      const result = await updateMcpServer(SRV_UUID_1, {
        name: "Updated",
        url: "https://example.com/new",
        authType: "oauth",
        oauthClientId: "cid-1",
        oauthClientSecret: "",
        oauthScope: "read",
        isPublic: false,
      });

      expect(result.ok).toBe(true);
      expect(chainable.set).toHaveBeenCalledWith(
        expect.not.objectContaining({ oauthClientSecret: expect.anything() }),
      );
      expect(chainable.delete).not.toHaveBeenCalled();
    });

    it("deletes mcpOAuthCredential when oauthScope or oauthClientSecret changes on oauth server", async () => {
      const existing = {
        id: SRV_UUID_1,
        url: "https://example.com/new",
        authType: "oauth",
        oauthClientId: "cid-1",
        oauthClientSecret: "enc-secret",
        oauthScope: "read",
      };
      chainable.where.mockResolvedValueOnce([existing]);
      chainable.returning.mockResolvedValueOnce([{ ...existing, oauthScope: "write" }]);

      const res = await updateMcpServer(SRV_UUID_1, {
        name: "Updated",
        url: "https://example.com/new",
        authType: "oauth",
        oauthClientId: "cid-1",
        oauthClientSecret: "new-secret",
        oauthScope: "write",
        isPublic: false,
      });
      expect(res.ok).toBe(true);
      expect(chainable.delete).toHaveBeenCalled();
    });

    it("deletes mcpOAuthCredential when oauthClientId changes on oauth server", async () => {
      const existing = {
        id: SRV_UUID_1,
        url: "https://example.com/new",
        authType: "oauth",
        oauthClientId: "cid-1",
        oauthClientSecret: "enc-secret",
        oauthScope: "read",
      };
      chainable.where.mockResolvedValueOnce([existing]);
      chainable.returning.mockResolvedValueOnce([{ ...existing, oauthClientId: "cid-2" }]);

      const res = await updateMcpServer(SRV_UUID_1, {
        name: "Updated",
        url: "https://example.com/new",
        authType: "oauth",
        oauthClientId: "cid-2",
        oauthClientSecret: "",
        oauthScope: "read",
        isPublic: false,
      });
      expect(res.ok).toBe(true);
      expect(chainable.delete).toHaveBeenCalled();
    });

    it("returns Not Found when update returning is empty", async () => {
      chainable.where.mockResolvedValueOnce([
        {
          id: SRV_UUID_1,
          url: "https://example.com/new",
          authType: "none",
        },
      ]);
      chainable.returning.mockResolvedValueOnce([]);

      const res = await updateMcpServer(SRV_UUID_1, {
        name: "Missing",
        url: "https://example.com/mcp",
        isPublic: false,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("NOT_FOUND");
    });

    it("throws Not Found when existing row is missing", async () => {
      chainable.where.mockResolvedValueOnce([]);

      const res = await updateMcpServer(MISSING_UUID, {
        name: "Missing",
        url: "https://example.com/mcp",
        isPublic: false,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.message).toBe("Not Found");
      }
    });

    it("rejects blocked internal URLs in both createMcpServer and updateMcpServer via async isBlockedUrl", async () => {
      mockIsBlockedUrl.mockResolvedValueOnce(true);
      const createRes = await createMcpServer({
        name: "Internal MCP",
        url: "http://127.0.0.1:9999/mcp",
        isPublic: false,
      });
      expect(createRes).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "FORBIDDEN",
          message: "URL points to a blocked or internal address",
        }),
      });

      mockIsBlockedUrl.mockResolvedValueOnce(true);
      const updateRes = await updateMcpServer(SRV_UUID_1, {
        name: "Internal MCP",
        url: "http://localhost:9999/mcp",
        isPublic: false,
      });
      expect(updateRes).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "FORBIDDEN",
          message: "URL points to a blocked or internal address",
        }),
      });
    });
  });
});

