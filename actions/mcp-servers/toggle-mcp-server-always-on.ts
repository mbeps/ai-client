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
 * Toggles the per-user `alwaysOn` default for an owned MCP server or installed
 * community server. Always-on connectors are automatically enabled for new and
 * unconfigured chats (unless overridden by an assistant/project `tools` list).
 *
 * @param id - UUID of the MCP server or installation to toggle.
 * @returns Result containing updated MCP server record with toggled `alwaysOn` status.
 */
export const toggleMcpServerAlwaysOn = defineAction(
  async (id: string): Promise<Result<McpServerRow, CommonError>> => {
    const session = await requireSession();

    const [toggledPersonal] = await db
      .update(mcpServer)
      .set({ alwaysOn: not(mcpServer.alwaysOn), updatedAt: new Date() })
      .where(and(eq(mcpServer.id, id), eq(mcpServer.userId, session.user.id)))
      .returning();

    if (toggledPersonal) {
      log.info(
        "Toggled MCP server alwaysOn state (serverId: {serverId}, alwaysOn: {alwaysOn})",
        {
          serverId: toggledPersonal.id,
          alwaysOn: toggledPersonal.alwaysOn,
        },
      );
      return ok(redactMcpServerRow({ ...toggledPersonal, isInstalled: false }));
    }

    const [toggledInstall] = await db
      .update(userMcpServerInstall)
      .set({
        alwaysOn: not(userMcpServerInstall.alwaysOn),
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
      "Toggled installed MCP server alwaysOn state (serverId: {serverId}, alwaysOn: {alwaysOn})",
      {
        serverId: sourceServer.id,
        alwaysOn: toggledInstall.alwaysOn,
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
