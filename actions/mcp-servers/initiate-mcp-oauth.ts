"use server";

import { auth as mcpAuth } from "@ai-sdk/mcp";
import { z } from "zod";
import { MCP_SETTINGS } from "@/config/mcp";
import { db } from "@/drizzle/db";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { mcpServerRowToConfig } from "@/lib/mcp/mcp-server-row-to-config";
import { McpOAuthProvider } from "@/lib/mcp/oauth/mcp-oauth-provider";
import { resolveEffectiveMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { safeMcpFetch } from "@/lib/mcp/safe-mcp-fetch";
import { withTimeout } from "@/lib/mcp/with-timeout";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "mcp", "oauth", "initiate"]);

const initiateMcpOAuthSchema = z.object({
  serverId: z
    .string()
    .min(1, "Server ID is required")
    .pipe(z.uuid("Invalid MCP server ID")),
});

export type InitiateMcpOAuthInput = z.infer<typeof initiateMcpOAuthSchema>;

export type InitiateMcpOAuthResult = {
  authorizationUrl?: string;
  alreadyAuthorized?: boolean;
};

/**
 * Initiates the OAuth 2.1 authorization flow for an MCP server.
 * Discovers metadata, registers dynamic client if needed, generates PKCE verifier,
 * saves state, and returns the authorization URL for user browser redirection.
 *
 * @param input - Contains serverId
 * @returns Result with authorizationUrl or alreadyAuthorized flag
 * @author Maruf Bepary
 */
export const initiateMcpOAuth = defineAction(
  async (
    input: InitiateMcpOAuthInput,
  ): Promise<Result<InitiateMcpOAuthResult, CommonError>> => {
    const session = await requireSession();

    const parsed = initiateMcpOAuthSchema.safeParse(input);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: parsed.error.issues[0].message,
      });
    }

    const { serverId } = parsed.data;

    const resolved = await resolveEffectiveMcpServerRow(
      serverId,
      session.user.id,
    );
    if (!resolved.ok) {
      return fail({
        code:
          resolved.reason === "disabled"
            ? ERROR_CODE.FORBIDDEN
            : ERROR_CODE.NOT_FOUND,
        message:
          resolved.reason === "disabled"
            ? "MCP server is disabled"
            : "MCP Server not found",
      });
    }

    const effectiveRow = resolved.row;
    const serverConfig = mcpServerRowToConfig(effectiveRow, session.user.id);
    const provider = new McpOAuthProvider({
      server: serverConfig,
      userId: session.user.id,
      db,
    });

    try {
      const authResult = await withTimeout(
        mcpAuth(provider, {
          serverUrl: effectiveRow.url,
          scope: serverConfig.oauthScope ?? undefined,
          fetchFn: safeMcpFetch,
        }),
        MCP_SETTINGS.MCP_TIMEOUT_MS,
        "OAuth authorization initiation",
      );

      if (authResult === "AUTHORIZED") {
        return ok({ alreadyAuthorized: true });
      }

      if (provider.lastAuthorizationUrl) {
        return ok({
          authorizationUrl: provider.lastAuthorizationUrl.toString(),
        });
      }

      const ref = crypto.randomUUID().slice(0, 8);
      return fail({
        code: ERROR_CODE.INTERNAL,
        message: "Failed to generate OAuth authorization URL",
        ref,
      });
    } catch (error) {
      if (error instanceof AppException) {
        return fail(error.error);
      }
      const ref = crypto.randomUUID().slice(0, 8);
      log.error("Failed to initiate MCP OAuth flow (ref: {ref}): {error}", {
        ref,
        serverId,
        error: error instanceof Error ? (error.stack ?? error.message) : error,
      });

      return fail({
        code: ERROR_CODE.INTERNAL,
        message: "Failed to initiate OAuth flow",
        ref,
      });
    }
  },
);
