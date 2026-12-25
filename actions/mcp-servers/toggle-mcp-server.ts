"use server";

import { and, eq, not, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { mapInstalledMcpServerRow } from "@/lib/mcp/map-installed-mcp-server-row";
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
    const parsedId = z.uuid().safeParse(id);
    if (!parsedId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid server or installation ID",
      });
    }
    const validId = parsedId.data;

    // 1. Try toggling owned personal server
    const [toggledPersonal] = await db
      .update(mcpServer)
      .set({ enabled: not(mcpServer.enabled), updatedAt: new Date() })
      .where(
        and(eq(mcpServer.id, validId), eq(mcpServer.userId, session.user.id)),
      )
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

    // 2. Toggle installed server only while the upstream server remains public.
    const installedResult = await db.transaction(async (tx) => {
      const [target] = await tx
        .select({
          installId: userMcpServerInstall.id,
          source: mcpServer,
        })
        .from(userMcpServerInstall)
        .innerJoin(mcpServer, eq(userMcpServerInstall.serverId, mcpServer.id))
        .where(
          and(
            eq(userMcpServerInstall.userId, session.user.id),
            eq(mcpServer.isPublic, true),
            or(
              eq(userMcpServerInstall.id, validId),
              eq(userMcpServerInstall.serverId, validId),
            ),
          ),
        )
        .limit(1);

      if (!target) {
        return null;
      }

      const [toggledInstall] = await tx
        .update(userMcpServerInstall)
        .set({
          enabled: not(userMcpServerInstall.enabled),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(userMcpServerInstall.id, target.installId),
            eq(userMcpServerInstall.userId, session.user.id),
          ),
        )
        .returning();

      if (!toggledInstall) {
        return null;
      }

      return { source: target.source, install: toggledInstall };
    });

    if (!installedResult) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    log.info(
      "Toggled installed MCP server state (serverId: {serverId}, enabled: {enabled})",
      {
        serverId: installedResult.source.id,
        enabled: installedResult.install.enabled,
      },
    );

    return ok(
      mapInstalledMcpServerRow(installedResult.source, installedResult.install),
    );
  },
);
