"use server";

import { and, eq, or } from "drizzle-orm";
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
import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "mcp", "tool-approvals"]);

const updateMcpToolApprovalsSchema = z.object({
  serverId: z.uuid(),
  autoApprovedTools: z.array(z.string().max(200)).max(200),
  blockedTools: z.array(z.string().max(200)).max(200).optional(),
});

/**
 * Updates the per-connector `autoApprovedTools` allowlist (and optional
 * `blockedTools` blocklist) for either an owned personal MCP server or a user's
 * installation of a public MCP server.
 *
 * @param input - Server identifier and updated lists of raw MCP tool names
 * @returns Result wrapping the updated McpServerRow
 */
export const updateMcpToolApprovals = defineAction(
  async (input: {
    serverId: string;
    autoApprovedTools: string[];
    blockedTools?: string[];
  }): Promise<Result<McpServerRow, CommonError>> => {
    const session = await requireSession();
    const parsed = updateMcpToolApprovalsSchema.safeParse(input);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: parsed.error.issues[0].message,
      });
    }
    const { serverId, autoApprovedTools, blockedTools } = parsed.data;
    const cleanedBlocked =
      blockedTools !== undefined
        ? [...new Set(blockedTools.map((t) => t.trim()).filter(Boolean))]
        : undefined;

    let existingBlocked: string[] = [];
    if (cleanedBlocked === undefined) {
      const [personal] = await db
        .select({ blockedTools: mcpServer.blockedTools })
        .from(mcpServer)
        .where(
          and(
            eq(mcpServer.id, serverId),
            eq(mcpServer.userId, session.user.id),
          ),
        );
      if (personal) {
        existingBlocked = personal.blockedTools ?? [];
      } else {
        const [install] = await db
          .select({ blockedTools: userMcpServerInstall.blockedTools })
          .from(userMcpServerInstall)
          .where(
            and(
              eq(userMcpServerInstall.userId, session.user.id),
              or(
                eq(userMcpServerInstall.id, serverId),
                eq(userMcpServerInstall.serverId, serverId),
              ),
            ),
          );
        existingBlocked = install?.blockedTools ?? [];
      }
    }

    const blockedSet = new Set(cleanedBlocked ?? existingBlocked);
    const cleaned = [
      ...new Set(autoApprovedTools.map((t) => t.trim()).filter(Boolean)),
    ].filter((t) => !blockedSet.has(t));

    const updatePayload = {
      autoApprovedTools: cleaned,
      ...(cleanedBlocked !== undefined ? { blockedTools: cleanedBlocked } : {}),
      updatedAt: new Date(),
    };

    const [updatedPersonal] = await db
      .update(mcpServer)
      .set(updatePayload)
      .where(
        and(eq(mcpServer.id, serverId), eq(mcpServer.userId, session.user.id)),
      )
      .returning();

    if (updatedPersonal) {
      log.info("Updated MCP server tool approvals", {
        serverId: updatedPersonal.id,
        count: cleaned.length,
        blockedCount: cleanedBlocked?.length,
      });
      return ok(
        redactMcpServerRow({
          ...updatedPersonal,
          isInstalled: false,
        }),
      );
    }

    const [updatedInstall] = await db
      .update(userMcpServerInstall)
      .set(updatePayload)
      .where(
        and(
          eq(userMcpServerInstall.userId, session.user.id),
          or(
            eq(userMcpServerInstall.id, serverId),
            eq(userMcpServerInstall.serverId, serverId),
          ),
        ),
      )
      .returning();

    if (!updatedInstall) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    const [sourceServer] = await db
      .select()
      .from(mcpServer)
      .where(eq(mcpServer.id, updatedInstall.serverId));

    if (!sourceServer) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    log.info("Updated installed MCP server tool approvals", {
      serverId: sourceServer.id,
      count: cleaned.length,
      blockedCount: cleanedBlocked?.length,
    });

    return ok(
      redactMcpServerRow({
        id: sourceServer.id,
        userId: sourceServer.userId,
        name: sourceServer.name,
        url: sourceServer.url,
        headers: updatedInstall.headers,
        enabled: updatedInstall.enabled,
        alwaysOn: updatedInstall.alwaysOn,
        isPublic: false,
        authType: sourceServer.authType,
        oauthClientId: updatedInstall.oauthClientId,
        oauthClientSecret: updatedInstall.oauthClientSecret,
        oauthScope: sourceServer.oauthScope,
        autoApprovedTools: updatedInstall.autoApprovedTools,
        blockedTools: updatedInstall.blockedTools ?? [],
        createdAt: updatedInstall.createdAt,
        updatedAt: updatedInstall.updatedAt,
        isInstalled: true,
        installId: updatedInstall.id,
      }),
    );
  },
);
