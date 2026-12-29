import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { message } from "@/drizzle/schemas/chat-schema";
import { auth } from "@/lib/auth/auth";
import { chatAbortRegistry } from "@/lib/chat/chat-abort-registry";
import { ERROR_CODE } from "@/lib/error/error-code";
import { readBoundedJson } from "@/lib/http/read-bounded-json";
import { inngest } from "@/lib/inngest/client";
import { fetchUserInngestRuns } from "@/lib/inngest/run-service/fetch-user-inngest-runs";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  isUserStorageFull,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";
import { chatRequestSchema } from "@/schemas/chat/chat";

const log = getLogger(["app", "api", "chat"]);

/**
 * Route segment configuration.
 *
 * @author Maruf Bepary
 */
export const maxDuration = 60;
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Dispatches AI chat response generation as an Inngest background job.
 * Checks authentication, validates payload schema, and publishes chat execution event.
 *
 * @param req - Incoming HTTP request with chat request payload
 * @returns JSON response with dispatch status and identifiers, or error response
 * @author Maruf Bepary
 */
export async function POST(req: Request) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) {
      return Response.json(
        { error: "Unauthorized", code: ERROR_CODE.UNAUTHORIZED },
        { status: 401 },
      );
    }

    const userId = session.user.id;
    const rateLimit = checkRateLimit(`chat:${userId}`, env.RATE_LIMIT_CHAT_RPM);
    if (!rateLimit.allowed) {
      return Response.json(
        { error: "Rate limit exceeded", code: ERROR_CODE.RATE_LIMIT },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
        },
      );
    }

    if (await isUserStorageFull(userId)) {
      return Response.json(
        {
          error: STORAGE_LIMIT_MESSAGE,
          code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
        },
        { status: 507 },
      );
    }

    const bodyResult = await readBoundedJson(req, 64 * 1024);
    if (!bodyResult.ok) {
      return Response.json(
        { error: bodyResult.error, code: bodyResult.code },
        { status: bodyResult.status },
      );
    }
    const body = bodyResult.data;

    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      log.warn("Invalid chat request: {details}", {
        details: z.flattenError(parsed.error),
      });
      return Response.json(
        {
          error: "Invalid request",
          code: ERROR_CODE.INVALID_INPUT,
          details: z.flattenError(parsed.error),
        },
        { status: 400 },
      );
    }

    const {
      chatId,
      userMessageId,
      model: requestedModel,
      reasoningEffort,
      selectedServerIds,
      selectedTools,
      selectedAgentId,
      selectedSkillIds,
      selectedKbIds,
      subagentsEnabled,
      subagentIds,
      subagentModelId,
      approvalMode,
    } = parsed.data;

    // Ensure model is undefined if empty or whitespace-only
    const model =
      requestedModel && requestedModel.trim() !== ""
        ? requestedModel
        : undefined;

    const accessResult = await requireAccess(userId, "chat", chatId, "use");

    if (!accessResult.ok) {
      log.warn(
        "Chat not found or access denied (chatId: {chatId}, userId: {userId}, code: {code})",
        { chatId, userId, code: accessResult.error.code },
      );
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

    // Single-flight guard: only one generation may run per chat at a time.
    // shortcut: in-memory registry covers single-instance fast path; Inngest run check covers multi-instance.
    // Upgrade path: advisory DB lock row if race window between dispatch and run start becomes observable.
    if (chatAbortRegistry.has(chatId)) {
      return Response.json(
        {
          error: "A response is already being generated",
          code: ERROR_CODE.CONFLICT,
        },
        { status: 409 },
      );
    }

    const [activeRuns, [userMsgRow]] = await Promise.all([
      fetchUserInngestRuns(userId, {
        status: ["RUNNING", "QUEUED"],
        limit: 5,
        chatId,
        anyUser: true,
      }),
      db
        .select({ id: message.id })
        .from(message)
        .where(and(eq(message.id, userMessageId), eq(message.chatId, chatId))),
    ]);

    if (!activeRuns.ok) {
      return Response.json(
        {
          error:
            "Unable to confirm whether a response is already running. Please retry.",
          code: activeRuns.error.code,
        },
        { status: 503 },
      );
    }

    if (
      activeRuns.value.some(
        (job) => job.type === "chat" && job.entityId === chatId,
      )
    ) {
      return Response.json(
        {
          error: "A response is already being generated",
          code: ERROR_CODE.CONFLICT,
        },
        { status: 409 },
      );
    }

    if (!userMsgRow) {
      return Response.json(
        {
          error: "User message not found in chat",
          code: ERROR_CODE.NOT_FOUND,
        },
        { status: 404 },
      );
    }

    await inngest.send({
      name: "chat/response.generate",
      data: {
        chatId,
        chatOwnerId: accessResult.value.ownerId,
        userId,
        userName: session.user.name,
        userEmail: session.user.email,
        userMessageId,
        model,
        reasoningEffort,
        selectedServerIds,
        selectedTools,
        selectedAgentId,
        selectedSkillIds,
        selectedKbIds,
        subagentsEnabled: subagentsEnabled ?? false,
        subagentIds,
        subagentModelId,
        approvalMode,
      },
    });

    return Response.json({ success: true, chatId, userMessageId });
  } catch (error: unknown) {
    const ref = crypto.randomUUID().slice(0, 8);
    log.error("Chat dispatch failed (ref: {ref}): {error}", {
      ref,
      error: error instanceof Error ? (error.stack ?? error.message) : error,
    });
    return Response.json(
      {
        error: `An internal error occurred. (Ref: ${ref})`,
        code: ERROR_CODE.INTERNAL,
        ref,
      },
      { status: 500 },
    );
  }
}
