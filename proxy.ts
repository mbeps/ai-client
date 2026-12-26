import { type NextRequest, NextResponse } from "next/server";
import { ROUTES } from "@/config/routes";
import { auth } from "@/lib/auth/auth";
import { ERROR_CODE } from "@/lib/error/error-code";
import { getLogger } from "@/lib/logger";
import { isStorageAllowedRoute } from "@/lib/storage/storage-helpers";
import { isUserStorageFull } from "@/lib/storage/storage-quota";

const log = getLogger(["app", "proxy"]);

/**
 * Public path prefixes that bypass authentication checks.
 * Everything else is treated as a protected route.
 */
const PUBLIC_PREFIXES = [
  ROUTES.AUTH.path, // login, 2fa, reset-password
  ROUTES.API.AUTH.path, // Better Auth handler at app/api/auth/[...all]/route.ts
  ROUTES.API.INNGEST.path, // Inngest serve handler
  ROUTES.API.MCP_OAUTH.CLIENT_METADATA.path, // Public OAuth Client ID Metadata Document (RFC 7591 / CIMD)
  ROUTES.API.WEBHOOKS.path, // Inbound workflow webhook endpoints verified via timing-safe secret
];

/**
 * Returns true if the pathname matches or sits under a public route prefix.
 */
function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Next.js proxy that enforces server-side authentication on all app routes.
 * Resolves the session from the HTTP-only JWT cookie set by the nextCookies() plugin.
 * Unauthenticated API requests receive 401 JSON; page requests redirect to login.
 *
 * @param request - Incoming Next.js HTTP request to check for valid session cookies
 * @returns Next response forwarding, 401 JSON, or redirecting to login
 * @author Maruf Bepary
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicPath(pathname)) {
    log.debug("Bypassing public path {pathname}", { pathname });
    return NextResponse.next();
  }

  let session: Awaited<ReturnType<typeof auth.api.getSession>> = null;
  try {
    session = await auth.api.getSession({
      headers: request.headers,
    });
  } catch (err) {
    log.warn("Failed to resolve session in proxy for {pathname}: {error}", {
      pathname,
      error: err instanceof Error ? err.message : String(err),
    });
    session = null;
  }

  if (!session) {
    if (
      pathname === ROUTES.API.path ||
      pathname.startsWith(`${ROUTES.API.path}/`)
    ) {
      return NextResponse.json(
        { error: "Unauthorized", code: ERROR_CODE.UNAUTHORIZED },
        { status: 401 },
      );
    }
    log.debug("Unauthenticated request to {pathname}, redirecting to login", {
      pathname,
    });
    const loginUrl = new URL(ROUTES.AUTH.LOGIN.path, request.url);
    return NextResponse.redirect(loginUrl);
  }

  log.debug("Session verified for {pathname}", { pathname });

  if (
    request.method === "GET" &&
    !pathname.startsWith(`${ROUTES.API.path}/`) &&
    pathname !== ROUTES.API.path &&
    !isStorageAllowedRoute(pathname)
  ) {
    try {
      if (await isUserStorageFull(session.user.id)) {
        log.debug(
          "User storage full, redirecting {pathname} to storage settings",
          { pathname },
        );
        return NextResponse.redirect(
          new URL(ROUTES.SETTINGS.STORAGE.path, request.url),
        );
      }
    } catch (err) {
      log.warn(
        "Failed to check user storage quota in proxy for {pathname}: {error}",
        {
          pathname,
          error: err instanceof Error ? err.message : String(err),
        },
      );
    }
  }

  return NextResponse.next();
}

/**
 * Run proxy on all routes except Next.js internals and favicon.
 */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.(?:ico|svg)).*)"],
};
