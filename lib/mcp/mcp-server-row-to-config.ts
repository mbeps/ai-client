import { decrypt } from "@/lib/encryption/decrypt";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";

/**
 * Safely decrypts a sensitive field if stored as AES-256-GCM ciphertext.
 * Falls back to original value if already plaintext, or null if missing/non-string.
 */
function safeDecryptField(value?: string | null): string | null {
  if (!value || typeof value !== "string") {
    return null;
  }
  try {
    return decrypt(value);
  } catch {
    return value;
  }
}

/**
 * Converts McpServerRow to McpServerConfig for SDK use.
 * Decrypts encrypted headers and oauthClientSecret at rest while safely falling back to plaintext.
 *
 * @param row - Database row from mcpServer table
 * @param userId - Optional overriding userId for installed/subscribed servers (defaults to row.userId)
 * @returns Configuration object for MCP SDK initialization
 * @author Maruf Bepary
 */
export function mcpServerRowToConfig(
  row: McpServerRow,
  userId?: string,
): McpServerConfig {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    headers: safeDecryptField(row.headers),
    authType:
      (row.authType as McpServerConfig["authType"]) ??
      (row.headers ? "headers" : "none"),
    oauthClientId: row.oauthClientId ?? null,
    oauthClientSecret: safeDecryptField(row.oauthClientSecret),
    oauthScope: row.oauthScope ?? null,
    autoApprovedTools: row.autoApprovedTools ?? [],
    blockedTools: row.blockedTools ?? [],
    userId: userId ?? row.userId,
  };
}
