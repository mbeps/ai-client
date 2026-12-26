"use server";

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import {
  mcpOAuthCredential,
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { mapInstalledMcpServerRow } from "@/lib/mcp/map-installed-mcp-server-row";
import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";
import type { Result } from "@/types/result";

/**
 * Lists all MCP servers configured by the authenticated user,
 * including owned personal servers and subscribed public community servers.
 * Returns servers ordered by most recently updated first.
 * Runs on server only — invoked from client via Server Action.
 *
 * @returns Result containing array of MCP server configurations.
 * @author Maruf Bepary
 */
export const listMcpServers = defineAction(
  async (): Promise<Result<McpServerRow[], CommonError>> => {
    const session = await requireSession();

    // Fetch OAuth credentials, personal servers, and installed public servers in parallel
    const [rawCreds, personalRows, installedRows] = await Promise.all([
      db
        .select({
          serverId: mcpOAuthCredential.serverId,
          accessToken: mcpOAuthCredential.accessToken,
        })
        .from(mcpOAuthCredential)
        .where(eq(mcpOAuthCredential.userId, session.user.id)),
      db
        .select()
        .from(mcpServer)
        .where(eq(mcpServer.userId, session.user.id))
        .orderBy(desc(mcpServer.updatedAt)),
      db
        .select({
          id: mcpServer.id,
          userId: mcpServer.userId,
          name: mcpServer.name,
          url: mcpServer.url,
          headers: userMcpServerInstall.headers,
          enabled: userMcpServerInstall.enabled,
          alwaysOn: userMcpServerInstall.alwaysOn,
          authType: mcpServer.authType,
          oauthClientId: userMcpServerInstall.oauthClientId,
          oauthClientSecret: userMcpServerInstall.oauthClientSecret,
          oauthScope: mcpServer.oauthScope,
          autoApprovedTools: userMcpServerInstall.autoApprovedTools,
          blockedTools: userMcpServerInstall.blockedTools,
          createdAt: userMcpServerInstall.createdAt,
          updatedAt: userMcpServerInstall.updatedAt,
          installId: userMcpServerInstall.id,
        })
        .from(userMcpServerInstall)
        .innerJoin(mcpServer, eq(userMcpServerInstall.serverId, mcpServer.id))
        .where(
          and(
            eq(userMcpServerInstall.userId, session.user.id),
            eq(mcpServer.isPublic, true),
            eq(mcpServer.enabled, true),
          ),
        )
        .orderBy(desc(userMcpServerInstall.updatedAt)),
    ]);

    const connectedServerIds = new Set(
      rawCreds.filter((c) => Boolean(c.accessToken)).map((c) => c.serverId),
    );

    const personal: McpServerRow[] = personalRows.map((r) =>
      redactMcpServerRow({
        ...r,
        oauthConnected: connectedServerIds.has(r.id),
        isInstalled: false,
      }),
    );

    const installed: McpServerRow[] = installedRows.map((r) =>
      mapInstalledMcpServerRow(
        {
          id: r.id,
          userId: r.userId,
          name: r.name,
          url: r.url,
          authType: r.authType,
          oauthScope: r.oauthScope,
        },
        {
          id: r.installId,
          headers: r.headers,
          enabled: r.enabled,
          alwaysOn: r.alwaysOn,
          oauthClientId: r.oauthClientId,
          oauthClientSecret: r.oauthClientSecret,
          autoApprovedTools: r.autoApprovedTools,
          blockedTools: r.blockedTools,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        },
        { oauthConnected: connectedServerIds.has(r.id) },
      ),
    );

    const sorted = [...personal, ...installed].sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );

    return ok(sorted);
  },
);
