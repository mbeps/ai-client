import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { env } from "@/config/env";
import { auth } from "@/lib/auth/auth";
import { abortChatStream } from "@/lib/chat/abort-chat-stream";
import { chatAbortRegistry } from "@/lib/chat/chat-abort-registry";
import { ERROR_CODE } from "@/lib/error/error-code";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { readBoundedJson } from "@/lib/http/read-bounded-json";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { stopChatRequestSchema } from "@/schemas/chat/chat";

const log = getLogger(["app", "api", "chat", "stop"]);

/**
 * Route segment configuration.
 *
 * @author Maruf Bepary
 */
export const maxDuration = 30;
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cancels an in-progress AI chat response generation.
 * Immediately aborts the active stream via ChatAbortRegistry, publishes a finish event
 * to Inngest Realtime to close connected clients, and sends a cancellation event.
 *
 * @param req - Incoming HTTP DELETE request containing the target chatId
 * @returns JSON response indicating whether cancellation succeeded
 * @author Maruf Bepary
 */
export async function DELETE(req: Request) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) {
      return Response.json(
        { error: "Unauthorized", code: ERROR_CODE.UNAUTHORIZED },
        { status: 401 },
      );
    }

    const userId = session.user.id;
    const rateLimit = checkRateLimit(
      `chat-stop:${userId}`,
      env.RATE_LIMIT_CHAT_RPM,
    );
    if (!rateLimit.allowed) {
      return Response.json(
        { error: "Rate limit exceeded", code: ERROR_CODE.RATE_LIMIT },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
        },
      );
    }

    const bodyResult = await readBoundedJson(req, 4 * 1024);
    if (!bodyResult.ok) {
      return Response.json(
        { error: bodyResult.error, code: bodyResult.code },
        { status: bodyResult.status },
      );
    }
    const body = bodyResult.data;

    const parsed = stopChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid request",
          code: ERROR_CODE.INVALID_INPUT,
          details: z.flattenError(parsed.error),
        },
        { status: 400 },
      );
    }

    const { chatId } = parsed.data;

    const accessResult = await requireAccess(userId, "chat", chatId, "use");

    if (!accessResult.ok) {
      const status =
        accessResult.error.code === ERROR_CODE.FORBIDDEN ? 403 : 404;
      return Response.json(
        {
          error:
            status === 403 ? "Forbidden" : "Chat not found or access denied",
          code: accessResult.error.code,
        },
        { status },
      );
    }

    const initiatorUserId = chatAbortRegistry.getInitiatorUserId(chatId);
    const isOwnerOrEditor =
      accessResult.value.role === "owner" ||
      accessResult.value.role === "editor";
    if (!isOwnerOrEditor && initiatorUserId && initiatorUserId !== userId) {
      return Response.json(
        {
          error: "Forbidden",
          code: ERROR_CODE.FORBIDDEN,
        },
        { status: 403 },
      );
    }

    const { abortedLocally, cancelDispatched } = await abortChatStream(
      chatId,
      userId,
    );
    if (!abortedLocally && !cancelDispatched) {
      const { ref } = maskInternalError("dispatch stop request");
      return Response.json(
        {
          error: "Stop could not be confirmed. Please try again.",
          code: ERROR_CODE.UPSTREAM_HTTP,
          ref,
        },
        { status: 503 },
      );
    }

    log.info(
      "Stop processed (chatId: {chatId}, abortedLocally: {abortedLocally})",
      {
        chatId,
        abortedLocally,
      },
    );

    return Response.json(
      { success: true, aborted: abortedLocally },
      { status: abortedLocally ? 200 : 202 },
    );
  } catch (error: unknown) {
    unstable_rethrow(error);
    const { code, message, ref } = maskInternalError("process stop request");
    return Response.json({ error: message, code, ref }, { status: 500 });
  }
}
