import { and, eq } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getBuiltInAgentById } from "@/config/built-in-agents";
import { ROUTES } from "@/config/routes";
import { db } from "@/drizzle/db";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";
import { auth } from "@/lib/auth/auth";
import { ERROR_CODE } from "@/lib/error/error-code";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { isStorageAllowedRoute } from "@/lib/storage/storage-helpers";
import { isUserStorageFull } from "@/lib/storage/storage-quota";

const log = getLogger(["app", "proxy"]);

const CHAT_DETAIL_RE = /^\/chats\/([^/]+)$/;
const AGENT_DETAIL_RE = /^\/agents\/([^/]+)$/;
const WORKFLOW_DETAIL_RE = /^\/workflow-builder\/([^/]+)$/;
const WORKFLOW_RUN_DETAIL_RE = /^\/workflow-builder\/([^/]+)\/([^/]+)$/;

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
 * Checks whether a single-segment `/chats/[id]`, `/agents/[id]`, `/workflow-builder/[id]`,
 * or `/workflow-builder/[id]/[runId]` request refers to a missing, inaccessible, or mismatched
 * record before streaming starts so Next.js can return HTTP 404.
 */
async function shouldReturnNotFound(
  pathname: string,
  userId: string,
): Promise<boolean> {
  const workflowRunMatch = WORKFLOW_RUN_DETAIL_RE.exec(pathname);
  if (workflowRunMatch) {
    const workflowId = decodeURIComponent(workflowRunMatch[1]);
    const runId = decodeURIComponent(workflowRunMatch[2]);
    if (
      !z.uuid().safeParse(workflowId).success ||
      !z.uuid().safeParse(runId).success
    ) {
      return true;
    }

    const access = await requireAccess(userId, "workflow", workflowId, "read");
    if (!access.ok) return true;

    const [runRow] = await db
      .select({ id: workflowRun.id })
      .from(workflowRun)
      .where(
        and(
          eq(workflowRun.id, runId),
          eq(workflowRun.workflowId, workflowId),
          eq(workflowRun.userId, userId),
        ),
      )
      .limit(1);
    return !runRow;
  }

  const chatMatch = CHAT_DETAIL_RE.exec(pathname);
  const agentMatch = AGENT_DETAIL_RE.exec(pathname);
  const workflowMatch = WORKFLOW_DETAIL_RE.exec(pathname);
  const match = chatMatch ?? agentMatch ?? workflowMatch;
  if (!match) return false;

  const decodedId = decodeURIComponent(match[1]);
  const kind = chatMatch ? "chat" : agentMatch ? "agent" : "workflow";
  if (
    (kind === "agent" &&
      (decodedId === "new" || getBuiltInAgentById(decodedId))) ||
    (kind === "workflow" && decodedId === "new")
  ) {
    return false;
  }
  if (!z.uuid().safeParse(decodedId).success) {
    return true;
  }

  const access = await requireAccess(userId, kind, decodedId, "read");
  return !access.ok;
}

/**
 * Next.js proxy that enforces server-side authentication on all app routes.
 * Resolves the session from the HTTP-only JWT cookie set by the nextCookies() plugin.
 * Unauthenticated API requests receive 401 JSON; page requests redirect to login.
 *
 * @param request - Incoming Next.js HTTP request to check for valid session cookies
 * @returns Next response forwarding, 401 JSON, 400/404 status, or redirecting to login
 * @author Maruf Bepary
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  try {
    decodeURIComponent(pathname);
  } catch {
    return new NextResponse("Bad Request", { status: 400 });
  }

  if (isPublicPath(pathname)) {
    log.debug("Bypassing public path {pathname}", { pathname });
    return NextResponse.next();
  }

  const isApi =
    pathname === ROUTES.API.path || pathname.startsWith(`${ROUTES.API.path}/`);
  const headers = { "Cache-Control": "no-store" };
  let session: Awaited<ReturnType<typeof auth.api.getSession>>;
  try {
    session = await auth.api.getSession({
      headers: request.headers,
    });
  } catch {
    const { code, message, ref } = maskInternalError("resolve proxy session");
    return isApi
      ? NextResponse.json(
          { error: message, code, ref },
          { status: 500, headers },
        )
      : new NextResponse(message, { status: 500, headers });
  }

  if (!session) {
    if (isApi) {
      return NextResponse.json(
        { error: "Unauthorized", code: ERROR_CODE.UNAUTHORIZED },
        { status: 401, headers },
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
    pathname !== ROUTES.API.path
  ) {
    try {
      if (await shouldReturnNotFound(pathname, session.user.id)) {
        return NextResponse.rewrite(request.url, { status: 404 });
      }
    } catch (err) {
      log.warn(
        "Failed to check resource existence in proxy for {pathname}: {error}",
        {
          pathname,
          error: err instanceof Error ? err.message : String(err),
        },
      );
    }

    if (!isStorageAllowedRoute(pathname)) {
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
  }

  return NextResponse.next();
}

/**
 * Run proxy on all routes except Next.js internals and favicon.
 */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.(?:ico|svg)).*)"],
};
