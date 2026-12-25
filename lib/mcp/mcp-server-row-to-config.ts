import { decryptStoredField } from "@/lib/encryption/decrypt-stored-field";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";

/**
 * Converts McpServerRow to McpServerConfig for SDK use.
 * Decrypts encrypted headers and oauthClientSecret fail-closed at rest.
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
  const rawHeaders = typeof row.headers === "string" ? row.headers : null;
  const rawSecret =
    typeof row.oauthClientSecret === "string" ? row.oauthClientSecret : null;

  return {
    id: row.id,
    name: row.name,
    url: row.url,
    headers: decryptStoredField(rawHeaders, `mcpServer.${row.id}.headers`),
    authType:
      (row.authType as McpServerConfig["authType"]) ??
      (row.headers ? "headers" : "none"),
    oauthClientId: row.oauthClientId ?? null,
    oauthClientSecret: decryptStoredField(
      rawSecret,
      `mcpServer.${row.id}.oauthClientSecret`,
    ),
    oauthScope: row.oauthScope ?? null,
    autoApprovedTools: row.autoApprovedTools ?? [],
    blockedTools: row.blockedTools ?? [],
    userId: userId ?? row.userId,
  };
}
