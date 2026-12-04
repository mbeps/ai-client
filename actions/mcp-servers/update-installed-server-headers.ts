"use server";

import { and, eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { userMcpServerInstall } from "@/drizzle/schemas/mcp-server-schema";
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
 * Updates the custom headers for an installed public MCP server.
 * Runs on server only — invoked from client via Server Action.
 *
 * @param installOrServerId - Installation ID or Server ID.
 * @param headers - Optional custom headers JSON string configured by subscriber.
 * @returns Result void.
 * @author Maruf Bepary
 */
export const updateInstalledServerHeaders = defineAction(
  async (
    installOrServerId: string,
    headers?: string | null,
    clearHeaders = false,
  ): Promise<Result<void, CommonError>> => {
    const session = await requireSession();

    const parsedId = z.string().uuid().safeParse(installOrServerId);
    if (!parsedId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid server or installation ID",
      });
    }

    const trimmedHeaders = headers?.trim() ?? "";
    if (trimmedHeaders.length > 0) {
      const parsedHeaders = mcpHeadersJsonSchema.safeParse(trimmedHeaders);
      if (!parsedHeaders.success) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: parsedHeaders.error.issues[0]?.message ?? "Invalid headers",
        });
      }
    }

    if (!trimmedHeaders && !clearHeaders) {
      return ok(undefined);
    }

    const updated = await db
      .update(userMcpServerInstall)
      .set({
        headers: trimmedHeaders ? encrypt(trimmedHeaders) : null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(userMcpServerInstall.userId, session.user.id),
          or(
            eq(userMcpServerInstall.id, parsedId.data),
            eq(userMcpServerInstall.serverId, parsedId.data),
          ),
        ),
      )
      .returning({ id: userMcpServerInstall.id });

    if (updated.length === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok(undefined);
  },
);
