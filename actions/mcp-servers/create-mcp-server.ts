"use server";

import { eq } from "drizzle-orm";
import { MCP_SETTINGS } from "@/config/mcp";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { buildServerConfig } from "@/lib/mcp/build-server-config";
import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { createMcpServerSchema } from "@/schemas/providers/mcp-server";
import type { CommonError } from "@/types/error/common-error";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";
import type { Result } from "@/types/result";
import type { CreateMcpServer } from "@/types/schemas/providers/mcp-server";

/**
 * Creates a new MCP server configuration for the authenticated user,
 * enforcing `MAX_MCP_SERVERS_PER_USER` across owned and installed servers.
 *
 * @param data - Server configuration object validated against createMcpServerSchema (name, url required).
 * @returns Result containing the newly created, redacted MCP server row.
 */
export const createMcpServer = defineAction(
  async (data: CreateMcpServer): Promise<Result<McpServerRow, CommonError>> => {
    const session = await requireSession();
    const validated = createMcpServerSchema.parse(data);

    if (await isBlockedUrl(validated.url)) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "URL points to a blocked or internal address",
      });
    }

    const [ownedRows, installedRows] = await Promise.all([
      db
        .select({ id: mcpServer.id })
        .from(mcpServer)
        .where(eq(mcpServer.userId, session.user.id)),
      db
        .select({ id: userMcpServerInstall.id })
        .from(userMcpServerInstall)
        .where(eq(userMcpServerInstall.userId, session.user.id)),
    ]);

    if (
      ownedRows.length + installedRows.length >=
      MCP_SETTINGS.MAX_MCP_SERVERS_PER_USER
    ) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: `Maximum of ${MCP_SETTINGS.MAX_MCP_SERVERS_PER_USER} MCP servers per user reached`,
      });
    }

    const [created] = await db
      .insert(mcpServer)
      .values({
        ...buildServerConfig(validated),
        userId: session.user.id,
      })
      .returning();

    return ok(redactMcpServerRow(created));
  },
);
