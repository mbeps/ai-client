import { describe, expect, it } from "vitest";
import { encrypt } from "@/lib/encryption/encrypt";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { mcpServerRowToConfig } from "@/lib/mcp/mcp-server-row-to-config";

describe("mcpServerRowToConfig", () => {
  it("maps McpServerRow to McpServerConfig correctly", () => {
    const plainHeaders = JSON.stringify({ Authorization: "Bearer tok" });
    const row = {
      id: "uuid-1",
      userId: "user-1",
      name: "My MCP",
      url: "http://localhost:3000/sse",
      headers: encrypt(plainHeaders),
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const config = mcpServerRowToConfig(row as any);

    expect(config).toEqual({
      id: "uuid-1",
      name: "My MCP",
      url: "http://localhost:3000/sse",
      headers: plainHeaders,
      authType: "headers",
      oauthClientId: null,
      oauthClientSecret: null,
      oauthScope: null,
      autoApprovedTools: [],
      blockedTools: [],
      userId: "user-1",
    });
  });

  it("forwards autoApprovedTools when present", () => {
    const row = {
      id: "uuid-approved",
      userId: "user-1",
      name: "Approved MCP",
      url: "http://localhost:3000/sse",
      headers: null,
      autoApprovedTools: ["search", "fetch"],
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const config = mcpServerRowToConfig(row as any);
    expect(config.autoApprovedTools).toEqual(["search", "fetch"]);
  });

  it("decrypts encrypted headers back to plaintext JSON", () => {
    const rawHeaders = JSON.stringify({ Authorization: "Bearer secret-token" });
    const encryptedHeaders = encrypt(rawHeaders);
    const row = {
      id: "uuid-2",
      userId: "user-1",
      name: "Encrypted MCP",
      url: "http://localhost:3000/sse",
      headers: encryptedHeaders,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const config = mcpServerRowToConfig(row as any);
    expect(config.headers).toBe(rawHeaders);
  });

  it("throws ProviderKeyCorruptedError for corrupted/unencrypted headers", () => {
    const row = {
      id: "uuid-plain-headers",
      userId: "user-1",
      name: "Plain Headers MCP",
      url: "http://localhost:3000/sse",
      headers: '{"Authorization": "Bearer plain"}',
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    expect(() => mcpServerRowToConfig(row as any)).toThrow(
      ProviderKeyCorruptedError,
    );
  });

  it("handles null or undefined headers safely", () => {
    const row = {
      id: "uuid-3",
      userId: "user-1",
      name: "No Headers MCP",
      url: "http://localhost:3000/sse",
      headers: null,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const config = mcpServerRowToConfig(row as any);
    expect(config.headers).toBeNull();
    expect(config.authType).toBe("none");
  });

  it("handles oauth server row and decrypts oauthClientSecret", () => {
    const row = {
      id: "uuid-oauth",
      userId: "user-1",
      name: "OAuth Server",
      url: "https://auth.example.com",
      authType: "oauth",
      oauthClientId: "client-id-xyz",
      oauthClientSecret: encrypt("client-secret-abc"),
      oauthScope: "tools:read",
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const config = mcpServerRowToConfig(row as any);
    expect(config.authType).toBe("oauth");
    expect(config.oauthClientId).toBe("client-id-xyz");
    expect(config.oauthClientSecret).toBe("client-secret-abc");
    expect(config.oauthScope).toBe("tools:read");
    expect(config.userId).toBe("user-1");

    const overriddenConfig = mcpServerRowToConfig(row as any, "user-override");
    expect(overriddenConfig.userId).toBe("user-override");
  });

  it("throws ProviderKeyCorruptedError for corrupted/unencrypted oauthClientSecret", () => {
    const row = {
      id: "uuid-plain-secret",
      userId: "user-1",
      name: "Plain Secret MCP",
      url: "https://auth.example.com",
      authType: "oauth",
      oauthClientSecret: "plain-unencrypted-secret",
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    expect(() => mcpServerRowToConfig(row as any)).toThrow(
      ProviderKeyCorruptedError,
    );
  });

  it("returns null for non-string headers or oauthClientSecret", () => {
    const row = {
      id: "uuid-non-str",
      userId: "user-1",
      name: "Bad Types",
      url: "https://auth.example.com",
      authType: "none",
      headers: 123,
      oauthClientSecret: { bad: true },
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const config = mcpServerRowToConfig(row as any);
    expect(config.headers).toBeNull();
    expect(config.oauthClientSecret).toBeNull();
  });
});
