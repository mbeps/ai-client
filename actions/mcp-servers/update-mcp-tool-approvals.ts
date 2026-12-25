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
import { mapInstalledMcpServerRow } from "@/lib/mcp/map-installed-mcp-server-row";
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

function buildToolApprovalUpdate(
  autoApprovedTools: string[],
  cleanedBlocked: string[] | undefined,
  existingBlocked: string[],
) {
  const blockedSet = new Set(cleanedBlocked ?? existingBlocked);
  const cleaned = [
    ...new Set(autoApprovedTools.map((t) => t.trim()).filter(Boolean)),
  ].filter((t) => !blockedSet.has(t));

  return {
    cleaned,
    updatePayload: {
      autoApprovedTools: cleaned,
      ...(cleanedBlocked !== undefined ? { blockedTools: cleanedBlocked } : {}),
      updatedAt: new Date(),
    },
  };
}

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

    const personalResult = await db.transaction(async (tx) => {
      const [personal] = await tx
        .select({ blockedTools: mcpServer.blockedTools })
        .from(mcpServer)
        .where(
          and(
            eq(mcpServer.id, serverId),
            eq(mcpServer.userId, session.user.id),
          ),
        );

      if (!personal) {
        return null;
      }

      const { cleaned, updatePayload } = buildToolApprovalUpdate(
        autoApprovedTools,
        cleanedBlocked,
        personal.blockedTools ?? [],
      );
      const [updated] = await tx
        .update(mcpServer)
        .set(updatePayload)
        .where(
          and(
            eq(mcpServer.id, serverId),
            eq(mcpServer.userId, session.user.id),
          ),
        )
        .returning();

      return updated ? { row: updated, count: cleaned.length } : null;
    });

    if (personalResult) {
      log.info("Updated MCP server tool approvals", {
        serverId: personalResult.row.id,
        count: personalResult.count,
        blockedCount: cleanedBlocked?.length,
      });
      return ok(
        redactMcpServerRow({
          ...personalResult.row,
          isInstalled: false,
        }),
      );
    }

    const installedResult = await db.transaction(async (tx) => {
      const [target] = await tx
        .select({
          installId: userMcpServerInstall.id,
          blockedTools: userMcpServerInstall.blockedTools,
          source: mcpServer,
        })
        .from(userMcpServerInstall)
        .innerJoin(mcpServer, eq(userMcpServerInstall.serverId, mcpServer.id))
        .where(
          and(
            eq(userMcpServerInstall.userId, session.user.id),
            eq(mcpServer.isPublic, true),
            or(
              eq(userMcpServerInstall.id, serverId),
              eq(userMcpServerInstall.serverId, serverId),
            ),
          ),
        )
        .limit(1);

      if (!target) {
        return null;
      }

      const { cleaned, updatePayload } = buildToolApprovalUpdate(
        autoApprovedTools,
        cleanedBlocked,
        target.blockedTools ?? [],
      );
      const [updatedInstall] = await tx
        .update(userMcpServerInstall)
        .set(updatePayload)
        .where(
          and(
            eq(userMcpServerInstall.id, target.installId),
            eq(userMcpServerInstall.userId, session.user.id),
          ),
        )
        .returning();

      if (!updatedInstall) {
        return null;
      }

      return {
        source: target.source,
        install: updatedInstall,
        count: cleaned.length,
      };
    });

    if (!installedResult) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    log.info("Updated installed MCP server tool approvals", {
      serverId: installedResult.source.id,
      count: installedResult.count,
      blockedCount: cleanedBlocked?.length,
    });

    return ok(
      mapInstalledMcpServerRow(installedResult.source, installedResult.install),
    );
  },
);
