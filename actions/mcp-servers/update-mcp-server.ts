"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import {
  mcpOAuthCredential,
  mcpServer,
} from "@/drizzle/schemas/mcp-server-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { buildServerConfig } from "@/lib/mcp/build-server-config";
import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { updateMcpServerSchema } from "@/schemas/providers/mcp-server";
import type { CommonError } from "@/types/error/common-error";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";
import type { Result } from "@/types/result";
import type { UpdateMcpServer } from "@/types/schemas/providers/mcp-server";

/**
 * Updates an existing MCP server configuration for the authenticated user.
 * Clears stale auth fields when switching authType and invalidates stored OAuth
 * credentials whenever OAuth-relevant fields or server URL change.
 *
 * @param id - UUID of the MCP server to update; must be owned by the authenticated user.
 * @param data - Updated server configuration validated against updateMcpServerSchema.
 * @returns Result containing updated MCP server row.
 * @author Maruf Bepary
 */
export const updateMcpServer = defineAction(
  async (
    id: string,
    data: UpdateMcpServer,
  ): Promise<Result<McpServerRow, CommonError>> => {
    const session = await requireSession();

    const parsedId = z.uuid().safeParse(id);
    if (!parsedId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid MCP server ID",
      });
    }

    const parsed = updateMcpServerSchema.parse(data);

    if (await isBlockedUrl(parsed.url)) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "URL points to a blocked or internal address",
      });
    }

    const values = buildServerConfig(parsed);
    // SEC-07: empty string means "no change" — preserve existing sensitive values
    const updateFields = { ...values };
    if (parsed.authType !== "headers") {
      updateFields.headers = null;
    } else if (parsed.headers === "") {
      delete (updateFields as { headers?: unknown }).headers;
    }

    if (parsed.authType !== "oauth") {
      updateFields.oauthClientId = null;
      updateFields.oauthClientSecret = null;
      updateFields.oauthScope = null;
    } else if (parsed.oauthClientSecret === "") {
      delete (updateFields as { oauthClientSecret?: unknown })
        .oauthClientSecret;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: mcpServer.id,
          url: mcpServer.url,
          authType: mcpServer.authType,
          oauthClientId: mcpServer.oauthClientId,
          oauthClientSecret: mcpServer.oauthClientSecret,
          oauthScope: mcpServer.oauthScope,
        })
        .from(mcpServer)
        .where(
          and(
            eq(mcpServer.id, parsedId.data),
            eq(mcpServer.userId, session.user.id),
          ),
        );

      if (!existing) {
        return null;
      }

      const [row] = await tx
        .update(mcpServer)
        .set({ ...updateFields, updatedAt: new Date() })
        .where(
          and(
            eq(mcpServer.id, parsedId.data),
            eq(mcpServer.userId, session.user.id),
          ),
        )
        .returning();

      if (!row) {
        return null;
      }

      const oauthChanged =
        parsed.authType !== "oauth" ||
        existing.authType !== parsed.authType ||
        existing.url !== parsed.url ||
        existing.oauthClientId !== updateFields.oauthClientId ||
        existing.oauthScope !== updateFields.oauthScope ||
        Boolean(parsed.oauthClientSecret);

      if (oauthChanged) {
        await tx
          .delete(mcpOAuthCredential)
          .where(eq(mcpOAuthCredential.serverId, parsedId.data));
      }

      return row;
    });

    if (!updated) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok(redactMcpServerRow(updated));
  },
);
