import { type NextRequest, NextResponse } from "next/server";
import { ROUTES } from "@/config/routes";
import { auth } from "@/lib/auth/auth";
import { ERROR_CODE } from "@/lib/error/error-code";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "proxy"]);

/**
 * Public path prefixes that bypass authentication checks.
 * Everything else is treated as a protected route.
 */
const PUBLIC_PREFIXES = [
  "/auth", // login, 2fa, reset-password
  "/api/auth", // Better Auth handler at app/api/auth/[...all]/route.ts
  "/api/inngest", // Inngest serve handler
  "/api/mcp/oauth/client-metadata", // Public OAuth Client ID Metadata Document (RFC 7591 / CIMD)
  "/api/webhooks/workflows", // Inbound workflow webhook endpoints verified via timing-safe secret
];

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
    if (pathname === "/api" || pathname.startsWith("/api/")) {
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
  return NextResponse.next();
}

/**
 * Run proxy on all routes except Next.js internals and favicon.
 */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
