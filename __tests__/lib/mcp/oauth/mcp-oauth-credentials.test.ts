import { describe, expect, it, vi, beforeEach } from "vitest";
import { encrypt } from "@/lib/encryption/encrypt";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import {
  claimMcpOAuthCredentialByState,
  getMcpOAuthCredential,
  invalidateMcpOAuthTokensIfMatching,
  saveMcpOAuthCredential,
  deleteMcpOAuthCredential,
} from "@/lib/mcp/oauth/mcp-oauth-credentials";

describe("mcp-oauth-credentials", () => {
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      query: {
        mcpOAuthCredential: {
          findFirst: vi.fn(),
        },
      },
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoUpdate: vi.fn().mockResolvedValue([{ id: "cred-1" }]),
        }),
      }),
      delete: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ id: "cred-1" }]),
      }),
    };
  });

  describe("getMcpOAuthCredential", () => {
    it("returns null when no credential is found", async () => {
      mockDb.query.mcpOAuthCredential.findFirst.mockResolvedValue(null);
      const res = await getMcpOAuthCredential(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
      });
      expect(res).toBeNull();
    });

    it("decrypts encrypted tokens, codeVerifier, and clientInformation", async () => {
      const plainAccessToken = "access-token-123";
      const plainRefreshToken = "refresh-token-456";
      const plainVerifier = "code-verifier-789";
      const clientInfo = { client_id: "cid-1", client_secret: "csec-1" };

      mockDb.query.mcpOAuthCredential.findFirst.mockResolvedValue({
        id: "cred-1",
        userId: "user-1",
        serverId: "srv-1",
        accessToken: encrypt(plainAccessToken),
        refreshToken: encrypt(plainRefreshToken),
        tokenType: "Bearer",
        scope: "read:tools",
        accessTokenExpiresAt: new Date(Date.now() + 3600 * 1000),
        clientInformation: encrypt(JSON.stringify(clientInfo)),
        authorizationServerInfo: JSON.stringify({
          authorizationServerUrl: "https://auth.example.com",
          tokenEndpoint: "https://auth.example.com/token",
        }),
        codeVerifier: encrypt(plainVerifier),
        oauthState: "state-123",
        stateExpiresAt: null,
      });

      const res = await getMcpOAuthCredential(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
      });

      expect(res).not.toBeNull();
      expect(res?.accessToken).toBe(plainAccessToken);
      expect(res?.refreshToken).toBe(plainRefreshToken);
      expect(res?.codeVerifier).toBe(plainVerifier);
      expect(res?.clientInformation).toEqual(clientInfo);
      expect(res?.authorizationServerInfo).toEqual({
        authorizationServerUrl: "https://auth.example.com",
        tokenEndpoint: "https://auth.example.com/token",
      });
    });

    it("fails closed on corrupted encrypted columns while parsing unencrypted authorizationServerInfo", async () => {
      mockDb.query.mcpOAuthCredential.findFirst.mockResolvedValueOnce({
        id: "cred-1",
        userId: "user-1",
        serverId: "srv-1",
        accessToken: "plain-unencrypted-token",
        authorizationServerInfo: null,
      });

      await expect(
        getMcpOAuthCredential(mockDb, {
          userId: "user-1",
          serverId: "srv-1",
        }),
      ).rejects.toThrow(ProviderKeyCorruptedError);

      mockDb.query.mcpOAuthCredential.findFirst.mockResolvedValueOnce({
        id: "cred-2",
        userId: "user-1",
        serverId: "srv-1",
        clientInformation: encrypt("invalid-json-content"),
        authorizationServerInfo: "not-valid-json",
      });

      const badJsonRes = await getMcpOAuthCredential(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
      });
      expect(badJsonRes?.clientInformation).toBeNull();
      expect(badJsonRes?.authorizationServerInfo).toBeNull();

      mockDb.query.mcpOAuthCredential.findFirst.mockResolvedValueOnce({
        id: "cred-3",
        userId: "user-1",
        serverId: "srv-1",
        clientInformation: { client_id: "already-parsed" },
        authorizationServerInfo: { authorizationServerUrl: "https://auth.test" },
      });

      const objRes = await getMcpOAuthCredential(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
      });
      expect(objRes?.clientInformation).toEqual({ client_id: "already-parsed" });
      expect(objRes?.authorizationServerInfo).toEqual({
        authorizationServerUrl: "https://auth.test",
      });
    });

    it("returns null for clientInformation when safeDecrypt returns empty string", async () => {
      mockDb.query.mcpOAuthCredential.findFirst.mockResolvedValue({
        id: "cred-1",
        userId: "user-1",
        serverId: "srv-1",
        clientInformation: encrypt(""),
      });

      const res = await getMcpOAuthCredential(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
      });

      expect(res?.clientInformation).toBeNull();
    });
  });

  describe("saveMcpOAuthCredential", () => {
    it("encrypts sensitive tokens and upserts into database", async () => {
      await saveMcpOAuthCredential(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
        accessToken: "raw-access-token",
        refreshToken: "raw-refresh-token",
        tokenType: "Bearer",
        scope: "read write",
        accessTokenExpiresAt: new Date(),
        clientInformation: { client_id: "123" },
        authorizationServerInfo: { authorizationServerUrl: "https://auth" },
        codeVerifier: "raw-verifier",
        oauthState: "state-abc",
        stateExpiresAt: new Date(),
      });

      expect(mockDb.insert).toHaveBeenCalled();
    });

    it("handles null values during partial updates", async () => {
      await saveMcpOAuthCredential(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
        accessToken: null,
        refreshToken: null,
        clientInformation: null,
        authorizationServerInfo: null,
        codeVerifier: null,
      });

      expect(mockDb.insert).toHaveBeenCalled();
    });
  });

  describe("deleteMcpOAuthCredential", () => {
    it("deletes credential for given userId and serverId", async () => {
      await deleteMcpOAuthCredential(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
      });

      expect(mockDb.delete).toHaveBeenCalled();
    });
  });

  describe("claimMcpOAuthCredentialByState", () => {
    it("atomically clears oauthState and returns decrypted credential", async () => {
      const returning = vi.fn().mockResolvedValue([
        {
          id: "cred-1",
          userId: "user-1",
          serverId: "srv-1",
          accessToken: encrypt("acc"),
          refreshToken: null,
          tokenType: "Bearer",
          scope: null,
          accessTokenExpiresAt: null,
          clientInformation: null,
          authorizationServerInfo: null,
          codeVerifier: encrypt("ver"),
          oauthState: null,
          stateExpiresAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);
      const where = vi.fn().mockReturnValue({ returning });
      const set = vi.fn().mockReturnValue({ where });
      mockDb.update = vi.fn().mockReturnValue({ set });

      const res = await claimMcpOAuthCredentialByState(mockDb, "state-1", "user-1");
      expect(res?.accessToken).toBe("acc");
      expect(res?.codeVerifier).toBe("ver");
      expect(set).toHaveBeenCalledWith(
        expect.objectContaining({ oauthState: null, stateExpiresAt: null }),
      );
    });

    it("returns null when state is already claimed, expired, or owned by another user", async () => {
      const returning = vi.fn().mockResolvedValue([]);
      mockDb.update = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({ returning }),
        }),
      });
      expect(
        await claimMcpOAuthCredentialByState(mockDb, "used", "foreign-user"),
      ).toBeNull();
    });
  });

  describe("invalidateMcpOAuthTokensIfMatching", () => {
    it("skips clearing tokens when stored generation differs from expected tokens", async () => {
      const updateFn = vi.fn();
      const tx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([
                {
                  accessToken: encrypt("fresh-access"),
                  refreshToken: encrypt("fresh-refresh"),
                },
              ]),
            }),
          }),
        }),
        update: updateFn,
      };
      mockDb.transaction = vi.fn(async (cb: any) => cb(tx));

      await invalidateMcpOAuthTokensIfMatching(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
        expectedAccessToken: "stale-access",
        expectedRefreshToken: "stale-refresh",
      });

      expect(updateFn).not.toHaveBeenCalled();
    });

    it("clears tokens under FOR UPDATE when generation matches", async () => {
      const whereUpdate = vi.fn().mockResolvedValue(undefined);
      const setUpdate = vi.fn().mockReturnValue({ where: whereUpdate });
      const tx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([
                {
                  accessToken: encrypt("stale-access"),
                  refreshToken: encrypt("stale-refresh"),
                },
              ]),
            }),
          }),
        }),
        update: vi.fn().mockReturnValue({ set: setUpdate }),
      };
      mockDb.transaction = vi.fn(async (cb: any) => cb(tx));

      await invalidateMcpOAuthTokensIfMatching(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
        expectedAccessToken: "stale-access",
      });

      expect(setUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          accessToken: null,
          refreshToken: null,
          accessTokenExpiresAt: null,
        }),
      );
    });

    it("clears corrupted ciphertext tokens instead of throwing ProviderKeyCorruptedError", async () => {
      const whereUpdate = vi.fn().mockResolvedValue(undefined);
      const setUpdate = vi.fn().mockReturnValue({ where: whereUpdate });
      const tx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([
                {
                  id: "cred-corrupt",
                  accessToken: "not-valid-ciphertext",
                  refreshToken: "also-invalid",
                },
              ]),
            }),
          }),
        }),
        update: vi.fn().mockReturnValue({ set: setUpdate }),
      };
      mockDb.transaction = vi.fn(async (cb: any) => cb(tx));

      await invalidateMcpOAuthTokensIfMatching(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
        expectedAccessToken: "stale-access",
      });

      expect(setUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          accessToken: null,
          refreshToken: null,
          accessTokenExpiresAt: null,
        }),
      );
    });

    it("rethrows unexpected non-corruption errors during token comparison", async () => {
      const updateFn = vi.fn();
      const tx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([
                {
                  id: "cred-err",
                  // Getter triggers an unexpected TypeError/Error inside try block
                  get accessToken(): string {
                    throw new Error("DB row access error");
                  },
                  refreshToken: null,
                },
              ]),
            }),
          }),
        }),
        update: updateFn,
      };
      mockDb.transaction = vi.fn(async (cb: any) => cb(tx));

      await expect(
        invalidateMcpOAuthTokensIfMatching(mockDb, {
          userId: "user-1",
          serverId: "srv-1",
          expectedAccessToken: "stale-access",
        }),
      ).rejects.toThrow("DB row access error");
      expect(updateFn).not.toHaveBeenCalled();
    });

    it("uses AND semantics: non-rotating { old_at, same_rt } does NOT wipe { new_at, same_rt }", async () => {
      const updateFn = vi.fn();
      const tx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([
                {
                  accessToken: encrypt("new-access"),
                  refreshToken: encrypt("same-refresh"),
                },
              ]),
            }),
          }),
        }),
        update: updateFn,
      };
      mockDb.transaction = vi.fn(async (cb: any) => cb(tx));

      await invalidateMcpOAuthTokensIfMatching(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
        expectedAccessToken: "old-access",
        expectedRefreshToken: "same-refresh",
      });

      expect(updateFn).not.toHaveBeenCalled();
    });

    it("skips clearing when only expectedRefreshToken differs", async () => {
      const updateFn = vi.fn();
      const tx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([
                {
                  accessToken: encrypt("same-access"),
                  refreshToken: encrypt("new-refresh"),
                },
              ]),
            }),
          }),
        }),
        update: updateFn,
      };
      mockDb.transaction = vi.fn(async (cb: any) => cb(tx));

      await invalidateMcpOAuthTokensIfMatching(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
        expectedAccessToken: "same-access",
        expectedRefreshToken: "old-refresh",
      });

      expect(updateFn).not.toHaveBeenCalled();
    });

    it("clears tokens unconditionally when neither expected token is provided", async () => {
      const whereUpdate = vi.fn().mockResolvedValue(undefined);
      const setUpdate = vi.fn().mockReturnValue({ where: whereUpdate });
      const tx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([
                {
                  accessToken: encrypt("any-access"),
                  refreshToken: encrypt("any-refresh"),
                },
              ]),
            }),
          }),
        }),
        update: vi.fn().mockReturnValue({ set: setUpdate }),
      };
      mockDb.transaction = vi.fn(async (cb: any) => cb(tx));

      await invalidateMcpOAuthTokensIfMatching(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
      });

      expect(setUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          accessToken: null,
          refreshToken: null,
        }),
      );
    });

    it("returns early when no credential row exists", async () => {
      const updateFn = vi.fn();
      const tx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        update: updateFn,
      };
      mockDb.transaction = vi.fn(async (cb: any) => cb(tx));

      await invalidateMcpOAuthTokensIfMatching(mockDb, {
        userId: "user-1",
        serverId: "srv-1",
      });

      expect(updateFn).not.toHaveBeenCalled();
    });
  });
});
