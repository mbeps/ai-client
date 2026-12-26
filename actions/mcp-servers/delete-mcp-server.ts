"use server";

import { and, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import {
  mcpOAuthCredential,
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { workflow } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { unbindToolPrefixesFromArrayColumn } from "@/lib/db/unbind-array-refs/unbind-tool-prefixes-from-array-column";
import { unbindWorkflowNodeMcpRefs } from "@/lib/db/unbind-array-refs/unbind-workflow-node-mcp-refs";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const deleteMcpServerIdsSchema = z.array(z.uuid()).max(100);

/**
 * Deletes one or more MCP server configurations for the authenticated user,
 * or uninstalls subscribed public MCP servers along with subscriber OAuth credentials,
 * and transactionally unbinds stale tool/workflow references.
 *
 * @param idOrIds - UUID or array of UUIDs of the MCP servers / installs to delete.
 * @returns Result with the number of MCP servers/subscriptions successfully deleted.
 * @author Maruf Bepary
 */
export const deleteMcpServer = defineAction(
  async (
    idOrIds: string | string[],
  ): Promise<Result<{ deletedCount: number }, CommonError>> => {
    const session = await requireSession();
    const rawIds = Array.isArray(idOrIds) ? idOrIds : [idOrIds];

    if (rawIds.length === 0) {
      return ok({ deletedCount: 0 });
    }

    const parsedIds = deleteMcpServerIdsSchema.safeParse(rawIds);
    if (!parsedIds.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid MCP server ID",
      });
    }
    const ids = parsedIds.data;

    const totalDeleted = await db.transaction(async (tx) => {
      // 1. Delete owned personal servers (cascades installs and credentials)
      const ownedResults = await tx
        .delete(mcpServer)
        .where(whereOwner(mcpServer, ids, session.user.id))
        .returning({ id: mcpServer.id });

      const deletedOwnedIds = ownedResults.map((r) => r.id);
      if (deletedOwnedIds.length > 0) {
        await Promise.all([
          unbindToolPrefixesFromArrayColumn(tx, agent, deletedOwnedIds),
          unbindToolPrefixesFromArrayColumn(tx, project, deletedOwnedIds),
          unbindToolPrefixesFromArrayColumn(tx, workflow, deletedOwnedIds),
          unbindWorkflowNodeMcpRefs(tx, deletedOwnedIds),
        ]);
      }

      // 2. Delete installed public servers and their subscriber OAuth credentials
      const installResults = await tx
        .delete(userMcpServerInstall)
        .where(
          and(
            eq(userMcpServerInstall.userId, session.user.id),
            or(
              inArray(userMcpServerInstall.id, ids),
              inArray(userMcpServerInstall.serverId, ids),
            ),
          ),
        )
        .returning({
          id: userMcpServerInstall.id,
          serverId: userMcpServerInstall.serverId,
        });

      const ownedIdSet = new Set(deletedOwnedIds);
      const uninstalledOnlyIds = installResults
        .map((r) => r.serverId)
        .filter((serverId) => !ownedIdSet.has(serverId));

      if (uninstalledOnlyIds.length > 0) {
        await Promise.all([
          tx
            .delete(mcpOAuthCredential)
            .where(
              and(
                eq(mcpOAuthCredential.userId, session.user.id),
                inArray(mcpOAuthCredential.serverId, uninstalledOnlyIds),
              ),
            ),
          unbindToolPrefixesFromArrayColumn(
            tx,
            agent,
            uninstalledOnlyIds,
            session.user.id,
          ),
          unbindToolPrefixesFromArrayColumn(
            tx,
            project,
            uninstalledOnlyIds,
            session.user.id,
          ),
          unbindToolPrefixesFromArrayColumn(
            tx,
            workflow,
            uninstalledOnlyIds,
            session.user.id,
          ),
          unbindWorkflowNodeMcpRefs(tx, uninstalledOnlyIds, session.user.id),
        ]);
      }

      return ownedResults.length + installResults.length;
    });

    if (totalDeleted === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok({ deletedCount: totalDeleted });
  },
);
