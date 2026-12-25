"use server";

import { and, eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import {
  mcpOAuthCredential,
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { requireSession } from "@/lib/auth/require-session";
import { encrypt } from "@/lib/encryption/encrypt";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { installedOAuthConfigSchema } from "@/schemas/providers/installed-oauth-config";
import { mcpHeadersJsonSchema } from "@/schemas/shared-fields";
import type { InstalledServerOAuthConfig } from "@/types/actions/mcp-servers/update-installed-server-headers";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Updates the custom headers and/or subscriber OAuth credentials for an installed
 * public MCP server. Runs on server only — invoked from client via Server Action.
 *
 * @param installOrServerId - Installation ID or Server ID.
 * @param headers - Optional custom headers JSON string configured by subscriber.
 * @param clearHeaders - When true, clears saved custom headers even if `headers` is empty.
 * @param oauthConfig - Optional subscriber OAuth client ID / secret overrides.
 * @returns Result void.
 * @author Maruf Bepary
 */
export const updateInstalledServerHeaders = defineAction(
  async (
    installOrServerId: string,
    headers?: string | null,
    clearHeaders = false,
    oauthConfig?: InstalledServerOAuthConfig,
  ): Promise<Result<void, CommonError>> => {
    const session = await requireSession();

    const parsedId = z.uuid().safeParse(installOrServerId);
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
          message: parsedHeaders.error.issues[0].message,
        });
      }
    }

    let parsedOAuth: InstalledServerOAuthConfig | undefined;
    if (oauthConfig !== undefined) {
      const result = installedOAuthConfigSchema.safeParse(oauthConfig);
      if (!result.success) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: result.error.issues[0].message,
        });
      }
      parsedOAuth = result.data;
    }

    const setFields: Partial<typeof userMcpServerInstall.$inferInsert> = {};
    if (trimmedHeaders) {
      setFields.headers = encrypt(trimmedHeaders);
    } else if (clearHeaders) {
      setFields.headers = null;
    }

    let hasOAuthChange = false;
    if (parsedOAuth) {
      if (parsedOAuth.oauthClientId !== undefined) {
        const trimmedClientId = parsedOAuth.oauthClientId?.trim() ?? "";
        setFields.oauthClientId = trimmedClientId || null;
        hasOAuthChange = true;
      }
      const trimmedSecret = parsedOAuth.oauthClientSecret?.trim() ?? "";
      if (trimmedSecret) {
        setFields.oauthClientSecret = encrypt(trimmedSecret);
        hasOAuthChange = true;
      } else if (parsedOAuth.clearOAuthClientSecret) {
        setFields.oauthClientSecret = null;
        hasOAuthChange = true;
      }
    }

    if (Object.keys(setFields).length === 0) {
      return ok(undefined);
    }

    const updated = await db.transaction(async (tx) => {
      // Only permit mutating credentials while the upstream server remains public.
      const [target] = await tx
        .select({
          installId: userMcpServerInstall.id,
          serverId: userMcpServerInstall.serverId,
        })
        .from(userMcpServerInstall)
        .innerJoin(mcpServer, eq(userMcpServerInstall.serverId, mcpServer.id))
        .where(
          and(
            eq(userMcpServerInstall.userId, session.user.id),
            eq(mcpServer.isPublic, true),
            or(
              eq(userMcpServerInstall.id, parsedId.data),
              eq(userMcpServerInstall.serverId, parsedId.data),
            ),
          ),
        )
        .limit(1);

      if (!target) {
        return [];
      }

      const rows = await tx
        .update(userMcpServerInstall)
        .set({
          ...setFields,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(userMcpServerInstall.id, target.installId),
            eq(userMcpServerInstall.userId, session.user.id),
          ),
        )
        .returning({
          id: userMcpServerInstall.id,
          serverId: userMcpServerInstall.serverId,
        });

      if (rows.length > 0 && hasOAuthChange) {
        await tx
          .delete(mcpOAuthCredential)
          .where(
            and(
              eq(mcpOAuthCredential.userId, session.user.id),
              eq(mcpOAuthCredential.serverId, target.serverId),
            ),
          );
      }

      return rows;
    });

    if (updated.length === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok(undefined);
  },
);
