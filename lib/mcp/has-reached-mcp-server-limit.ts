import { eq } from "drizzle-orm";
import { MCP_SETTINGS } from "@/config/mcp";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";

/**
 * Checks whether a user has reached `MCP_SETTINGS.MAX_MCP_SERVERS_PER_USER`
 * across owned MCP servers and installed public community servers.
 *
 * @param userId - Authenticated user ID.
 * @returns `true` if the combined server count meets or exceeds the limit.
 */
export async function hasReachedMcpServerLimit(
  userId: string,
): Promise<boolean> {
  const [ownedRows, installedRows] = await Promise.all([
    db
      .select({ id: mcpServer.id })
      .from(mcpServer)
      .where(eq(mcpServer.userId, userId)),
    db
      .select({ id: userMcpServerInstall.id })
      .from(userMcpServerInstall)
      .where(eq(userMcpServerInstall.userId, userId)),
  ]);

  return (
    ownedRows.length + installedRows.length >=
    MCP_SETTINGS.MAX_MCP_SERVERS_PER_USER
  );
}
