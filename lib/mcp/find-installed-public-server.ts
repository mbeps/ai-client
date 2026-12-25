import { and, eq, or } from "drizzle-orm";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import type { DbTransaction } from "@/types/db/db-transaction";

/**
 * Loads and row-locks an installed public MCP server within a transaction so
 * concurrent `isPublic = false` updates cannot race past the visibility check.
 */
export async function findInstalledPublicServerForUpdate(
  tx: DbTransaction,
  userId: string,
  id: string,
) {
  const [target] = await tx
    .select({
      installId: userMcpServerInstall.id,
      serverId: userMcpServerInstall.serverId,
      blockedTools: userMcpServerInstall.blockedTools,
      source: mcpServer,
    })
    .from(userMcpServerInstall)
    .innerJoin(mcpServer, eq(userMcpServerInstall.serverId, mcpServer.id))
    .where(
      and(
        eq(userMcpServerInstall.userId, userId),
        eq(mcpServer.isPublic, true),
        or(
          eq(userMcpServerInstall.id, id),
          eq(userMcpServerInstall.serverId, id),
        ),
      ),
    )
    .limit(1)
    .for("update");

  return target ?? null;
}
