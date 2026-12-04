"use server";

import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import type { McpAuthType } from "@/schemas/providers/mcp-server";
import type { CommonError } from "@/types/error/common-error";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Result } from "@/types/result";

const PUBLIC_MCP_SERVER_LIMIT = 200;

/**
 * Fetches publicly shared MCP servers that are enabled (capped at 200, newest first).
 * Excludes servers owned by the current user.
 * Strips sensitive credentials (headers, oauthClientId, oauthClientSecret).
 *
 * @returns Result containing array of PublicMcpServer configurations.
 * @author Maruf Bepary
 */
export const listPublicMcpServers = defineAction(
  async (): Promise<Result<PublicMcpServer[], CommonError>> => {
    const session = await requireSession();

    const [rows, installs] = await Promise.all([
      db
        .select({
          id: mcpServer.id,
          userId: mcpServer.userId,
          name: mcpServer.name,
          url: mcpServer.url,
          authType: mcpServer.authType,
          oauthScope: mcpServer.oauthScope,
          enabled: mcpServer.enabled,
          isPublic: mcpServer.isPublic,
          autoApprovedTools: mcpServer.autoApprovedTools,
          blockedTools: mcpServer.blockedTools,
          createdAt: mcpServer.createdAt,
          updatedAt: mcpServer.updatedAt,
        })
        .from(mcpServer)
        .where(
          and(
            eq(mcpServer.isPublic, true),
            eq(mcpServer.enabled, true),
            ne(mcpServer.userId, session.user.id),
          ),
        )
        .orderBy(desc(mcpServer.updatedAt))
        .limit(PUBLIC_MCP_SERVER_LIMIT),
      db
        .select({
          id: userMcpServerInstall.id,
          serverId: userMcpServerInstall.serverId,
        })
        .from(userMcpServerInstall)
        .where(eq(userMcpServerInstall.userId, session.user.id)),
    ]);

    const installMap = new Map(installs.map((i) => [i.serverId, i.id]));

    const mapped: PublicMcpServer[] = rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      name: row.name,
      url: row.url,
      authType: row.authType as McpAuthType,
      oauthScope: row.oauthScope ?? undefined,
      enabled: row.enabled,
      isPublic: true,
      autoApprovedTools: row.autoApprovedTools,
      blockedTools: row.blockedTools,
      isInstalled: installMap.has(row.id),
      installId: installMap.get(row.id),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));

    return ok(mapped);
  },
);
