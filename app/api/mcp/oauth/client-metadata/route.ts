import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { ROUTES } from "@/config/routes";

/**
 * Public endpoint serving Client ID Metadata Document (CIMD / RFC 7591).
 * Allows OAuth authorization servers supporting CIMD to verify client identity,
 * callback URIs, and supported grant types without manual client pre-registration.
 *
 * @author Maruf Bepary
 */
export async function GET() {
  const baseUrl = env.BETTER_AUTH_URL;
  const redirectUri = new URL(
    ROUTES.API.MCP_OAUTH.CALLBACK.path,
    baseUrl,
  ).toString();
  const clientUri = new URL(
    ROUTES.API.MCP_OAUTH.CLIENT_METADATA.path,
    baseUrl,
  ).toString();

  const metadata = {
    client_id: clientUri,
    client_name: "Antigravity AI Client",
    client_uri: clientUri,
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };

  return NextResponse.json(metadata, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
