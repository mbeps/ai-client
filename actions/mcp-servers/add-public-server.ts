"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { MCP_SETTINGS } from "@/config/mcp";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { requireSession } from "@/lib/auth/require-session";
import { encrypt } from "@/lib/encryption/encrypt";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { mcpHeadersJsonSchema } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Installs/subscribes to a public MCP server for the current user.
 * References the original server row without duplicating it, avoiding copies of copies.
 * Users can optionally supply their own private custom headers.
 * Runs on server only — invoked from client via Server Action.
 *
 * @param publicServerId - The source public MCP server ID to install.
 * @param headers - Optional custom headers JSON string configured by the subscriber.
 * @returns Result with ID of the newly created installation record or existing installation ID.
 * @author Maruf Bepary
 */
export const addPublicServer = defineAction(
  async (
    publicServerId: string,
    headers?: string,
  ): Promise<Result<string, CommonError>> => {
    const session = await requireSession();

    const parsedId = z.uuid().safeParse(publicServerId);
    if (!parsedId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid public server ID",
      });
    }

    const trimmedHeaders = headers?.trim() ?? "";
    if (trimmedHeaders.length > 0) {
      const parsedHeaders = mcpHeadersJsonSchema.safeParse(trimmedHeaders);
      if (!parsedHeaders.success) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: parsedHeaders.error.issues[0].message,
        });
      }
    }

    // 1. Fetch the public server definition from the database
    const [source] = await db
      .select()
      .from(mcpServer)
      .where(
        and(
          eq(mcpServer.id, parsedId.data),
          eq(mcpServer.isPublic, true),
          eq(mcpServer.enabled, true),
        ),
      );

    if (!source) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message:
          "The requested public server was not found or is currently unavailable.",
      });
    }

    // 2. Prevent the owner from installing their own public server
    if (source.userId === session.user.id) {
      return fail({
        code: ERROR_CODE.CONFLICT,
        message: "You already own this server in your personal list.",
      });
    }

    // 3. Check if already installed
    const [existingInstall] = await db
      .select({ id: userMcpServerInstall.id })
      .from(userMcpServerInstall)
      .where(
        and(
          eq(userMcpServerInstall.userId, session.user.id),
          eq(userMcpServerInstall.serverId, parsedId.data),
        ),
      );

    if (existingInstall) {
      return ok(existingInstall.id);
    }

    // 4. Enforce per-user MCP server cap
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

    // 5. Create an installation reference row for the current user (idempotent on conflict)
    const [created] = await db
      .insert(userMcpServerInstall)
      .values({
        userId: session.user.id,
        serverId: parsedId.data,
        headers: trimmedHeaders ? encrypt(trimmedHeaders) : null,
        enabled: true,
      })
      .onConflictDoNothing()
      .returning({ id: userMcpServerInstall.id });

    if (created) {
      return ok(created.id);
    }

    const [conflictRow] = await db
      .select({ id: userMcpServerInstall.id })
      .from(userMcpServerInstall)
      .where(
        and(
          eq(userMcpServerInstall.userId, session.user.id),
          eq(userMcpServerInstall.serverId, parsedId.data),
        ),
      );

    return ok(conflictRow.id);
  },
);
