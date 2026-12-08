import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { mcpServerRowToConfig } from "@/lib/mcp/mcp-server-row-to-config";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";

/**
 * Loads all enabled MCP servers accessible to a user: both user-owned servers
 * and enabled public servers the user has installed, including `blockedTools`
 * and `autoApprovedTools`.
 *
 * @param userId - Authenticated user ID
 * @returns Decrypted `McpServerConfig` list
 * @author Maruf Bepary
 */
export async function loadUserEnabledMcpServers(
  userId: string,
): Promise<McpServerConfig[]> {
  const [personal, installed] = await Promise.all([
    db
      .select({
        id: mcpServer.id,
        name: mcpServer.name,
        url: mcpServer.url,
        headers: mcpServer.headers,
        authType: mcpServer.authType,
        oauthClientId: mcpServer.oauthClientId,
        oauthClientSecret: mcpServer.oauthClientSecret,
        oauthScope: mcpServer.oauthScope,
        autoApprovedTools: mcpServer.autoApprovedTools,
        blockedTools: mcpServer.blockedTools,
      })
      .from(mcpServer)
      .where(and(eq(mcpServer.userId, userId), eq(mcpServer.enabled, true))),
    db
      .select({
        id: mcpServer.id,
        name: mcpServer.name,
        url: mcpServer.url,
        headers: userMcpServerInstall.headers,
        authType: mcpServer.authType,
        oauthClientId: userMcpServerInstall.oauthClientId,
        oauthClientSecret: userMcpServerInstall.oauthClientSecret,
        oauthScope: mcpServer.oauthScope,
        autoApprovedTools: userMcpServerInstall.autoApprovedTools,
        blockedTools: userMcpServerInstall.blockedTools,
      })
      .from(userMcpServerInstall)
      .innerJoin(mcpServer, eq(userMcpServerInstall.serverId, mcpServer.id))
      .where(
        and(
          eq(userMcpServerInstall.userId, userId),
          eq(userMcpServerInstall.enabled, true),
          eq(mcpServer.isPublic, true),
          eq(mcpServer.enabled, true),
        ),
      ),
  ]);

  return [...personal, ...installed].map((row) =>
    mcpServerRowToConfig(row as McpServerRow, userId),
  );
}
