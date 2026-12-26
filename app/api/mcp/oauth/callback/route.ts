import { auth as mcpAuth } from "@ai-sdk/mcp";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { MCP_SETTINGS } from "@/config/mcp";
import { ROUTES } from "@/config/routes";
import { db } from "@/drizzle/db";
import { auth } from "@/lib/auth/auth";
import { getLogger } from "@/lib/logger";
import { mcpServerRowToConfig } from "@/lib/mcp/mcp-server-row-to-config";
import {
  claimMcpOAuthCredentialByState,
  saveMcpOAuthCredential,
} from "@/lib/mcp/oauth/mcp-oauth-credentials";
import { McpOAuthProvider } from "@/lib/mcp/oauth/mcp-oauth-provider";
import { resolveEffectiveMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { safeMcpFetch } from "@/lib/mcp/safe-mcp-fetch";
import { withTimeout } from "@/lib/mcp/with-timeout";

const log = getLogger(["app", "api", "mcp", "oauth", "callback"]);

/** Strips control characters and angle brackets from OAuth error descriptions and caps length at 200 chars. */
function sanitizeErrorDescription(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length && out.length < 200; i++) {
    const code = raw.charCodeAt(i);
    out += code < 0x20 || code === 0x3c || code === 0x3e ? " " : raw[i];
  }
  return out.trim().slice(0, 200);
}

/**
 * Handles the OAuth 2.1 authorization callback from MCP authorization servers.
 * Validates state against CSRF, verifies authenticated session, exchanges authorization code
 * for tokens using PKCE verifier, stores encrypted tokens, and redirects back to connector settings.
 *
 * @author Maruf Bepary
 */
export async function GET(req: Request) {
  const baseUrl = env.BETTER_AUTH_URL;
  try {
    const url = new URL(req.url);

    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) {
      return NextResponse.redirect(
        new URL(
          `${ROUTES.SETTINGS.CONNECTORS.path}?error=unauthorized`,
          baseUrl,
        ),
      );
    }

    const oauthError = url.searchParams.get("error");
    const errorDescription = url.searchParams.get("error_description");
    if (oauthError) {
      const safeDescription = sanitizeErrorDescription(
        errorDescription || oauthError,
      );
      log.warn("OAuth authorization error received: {error} - {description}", {
        error: oauthError,
        description: safeDescription,
      });
      return NextResponse.redirect(
        new URL(
          `${ROUTES.SETTINGS.CONNECTORS.path}?error=oauth_rejected&error_description=${encodeURIComponent(
            safeDescription,
          )}`,
          baseUrl,
        ),
      );
    }

    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const iss = url.searchParams.get("iss") ?? undefined;

    if (!code || !state) {
      return NextResponse.redirect(
        new URL(
          `${ROUTES.SETTINGS.CONNECTORS.path}?error=missing_params`,
          baseUrl,
        ),
      );
    }

    const credential = await claimMcpOAuthCredentialByState(
      db,
      state,
      session.user.id,
    );
    if (!credential) {
      log.warn("OAuth callback received with invalid or expired state");
      return NextResponse.redirect(
        new URL(
          `${ROUTES.SETTINGS.CONNECTORS.path}?error=invalid_or_expired_state`,
          baseUrl,
        ),
      );
    }

    const resolved = await resolveEffectiveMcpServerRow(
      credential.serverId,
      session.user.id,
    );

    if (!resolved.ok) {
      log.warn("OAuth callback target server not accessible: {serverId}", {
        serverId: credential.serverId,
        reason: resolved.reason,
      });
      return NextResponse.redirect(
        new URL(
          resolved.reason === "disabled"
            ? `${ROUTES.SETTINGS.CONNECTORS.path}?error=server_disabled`
            : `${ROUTES.SETTINGS.CONNECTORS.path}?error=server_not_found`,
          baseUrl,
        ),
      );
    }

    const serverRow = resolved.row;
    const serverConfig = mcpServerRowToConfig(serverRow, session.user.id);
    const provider = new McpOAuthProvider({
      server: serverConfig,
      userId: session.user.id,
      db,
      initialStoredState: state,
    });

    try {
      await withTimeout(
        mcpAuth(provider, {
          serverUrl: serverRow.url,
          authorizationCode: code,
          callbackState: state,
          callbackIssuer: iss,
          fetchFn: safeMcpFetch,
        }),
        MCP_SETTINGS.MCP_TIMEOUT_MS,
        "OAuth token exchange",
      );

      log.info("OAuth exchange completed successfully for server {serverId}", {
        serverId: serverRow.id,
        userId: session.user.id,
      });

      return NextResponse.redirect(
        new URL(
          `${ROUTES.SETTINGS.CONNECTORS.detail(serverRow.id)}?oauth=connected`,
          baseUrl,
        ),
      );
    } catch (error) {
      const ref = crypto.randomUUID().slice(0, 8);
      log.error("OAuth token exchange failed (ref: {ref}): {error}", {
        ref,
        serverId: serverRow.id,
        error: error instanceof Error ? (error.stack ?? error.message) : error,
      });

      return NextResponse.redirect(
        new URL(
          `${ROUTES.SETTINGS.CONNECTORS.detail(serverRow.id)}?error=oauth_exchange_failed&ref=${ref}`,
          baseUrl,
        ),
      );
    } finally {
      await saveMcpOAuthCredential(db, {
        userId: session.user.id,
        serverId: serverRow.id,
        codeVerifier: null,
      }).catch(() => {});
    }
  } catch (error) {
    const ref = crypto.randomUUID().slice(0, 8);
    log.error("OAuth callback unexpected failure (ref: {ref}): {error}", {
      ref,
      error: error instanceof Error ? (error.stack ?? error.message) : error,
    });
    return NextResponse.redirect(
      new URL(
        `${ROUTES.SETTINGS.CONNECTORS.path}?error=oauth_callback_failed&ref=${ref}`,
        baseUrl,
      ),
    );
  }
}
