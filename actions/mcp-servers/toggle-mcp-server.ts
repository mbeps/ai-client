"use server";

import { and, eq, not, or } from "drizzle-orm";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "mcp"]);

/**
 * Toggles the enabled/disabled status of an MCP server or installed community server.
 * Flips the enabled boolean and returns the updated server state.
 * Disabling prevents the server from being used in chat or tool discovery.
 * Runs on server only — invoked from client via Server Action.
 *
 * @param id - UUID of the MCP server or installation to toggle.
 * @returns Result containing updated MCP server record with toggled enabled status.
 * @author Maruf Bepary
 */
export const toggleMcpServer = defineAction(
  async (id: string): Promise<Result<McpServerRow, CommonError>> => {
    const session = await requireSession();

    // 1. Try toggling owned personal server
    const [toggledPersonal] = await db
      .update(mcpServer)
      .set({ enabled: not(mcpServer.enabled), updatedAt: new Date() })
      .where(and(eq(mcpServer.id, id), eq(mcpServer.userId, session.user.id)))
      .returning();

    if (toggledPersonal) {
      log.info(
        "Toggled MCP server state (serverId: {serverId}, enabled: {enabled})",
        {
          serverId: toggledPersonal.id,
          enabled: toggledPersonal.enabled,
        },
      );
      return ok(redactMcpServerRow({ ...toggledPersonal, isInstalled: false }));
    }

    // 2. Try toggling installed public server
    const [toggledInstall] = await db
      .update(userMcpServerInstall)
      .set({
        enabled: not(userMcpServerInstall.enabled),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(userMcpServerInstall.userId, session.user.id),
          or(
            eq(userMcpServerInstall.id, id),
            eq(userMcpServerInstall.serverId, id),
          ),
        ),
      )
      .returning();

    if (!toggledInstall) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    // Fetch the underlying public server info
    const [sourceServer] = await db
      .select()
      .from(mcpServer)
      .where(eq(mcpServer.id, toggledInstall.serverId));

    if (!sourceServer) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    log.info(
      "Toggled installed MCP server state (serverId: {serverId}, enabled: {enabled})",
      {
        serverId: sourceServer.id,
        enabled: toggledInstall.enabled,
      },
    );

    return ok(
      redactMcpServerRow({
        id: sourceServer.id,
        userId: sourceServer.userId,
        name: sourceServer.name,
        url: sourceServer.url,
        headers: toggledInstall.headers,
        enabled: toggledInstall.enabled,
        alwaysOn: toggledInstall.alwaysOn,
        isPublic: false,
        authType: sourceServer.authType,
        oauthClientId: toggledInstall.oauthClientId,
        oauthClientSecret: toggledInstall.oauthClientSecret,
        oauthScope: sourceServer.oauthScope,
        autoApprovedTools: toggledInstall.autoApprovedTools ?? [],
        blockedTools: toggledInstall.blockedTools ?? [],
        createdAt: toggledInstall.createdAt,
        updatedAt: toggledInstall.updatedAt,
        isInstalled: true,
        installId: toggledInstall.id,
      }),
    );
  },
);
