"use server";

import { eq } from "drizzle-orm";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { chat } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { compactChatThread } from "@/lib/chat/compact-chat-thread";
import { loadThreadFromDb } from "@/lib/chat/load-thread-from-db";
import { mapMessageFromDb } from "@/lib/chat/map-message-from-db";
import { resolveDefaultChatProvider } from "@/lib/chat/resolve-default-chat-provider";
import { resolveProvider } from "@/lib/chat/resolve-provider";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { compactChatSchema } from "@/schemas/chat/chat";

/**
 * Manually compacts a chat conversation's active branch into a system checkpoint summary.
 *
 * @author Maruf Bepary
 */
export const compactChat = defineAction(async (rawInput: unknown) => {
  const session = await requireSession();
  const { allowed, retryAfterSeconds } = checkRateLimit(
    `compact:${session.user.id}`,
    env.RATE_LIMIT_CHAT_RPM,
  );
  if (!allowed) {
    return fail({
      code: ERROR_CODE.RATE_LIMIT,
      message: `Too many requests. Please try again in ${retryAfterSeconds}s.`,
      retryAfterSeconds,
    });
  }
  const parsed = compactChatSchema.safeParse(rawInput);

  if (!parsed.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid compaction request",
    });
  }

  const { chatId, modelId } = parsed.data;

  const accessResult = await requireAccess(
    session.user.id,
    "chat",
    chatId,
    "use",
  );
  if (!accessResult.ok) {
    return accessResult;
  }

  const [chatRow] = await db
    .select({
      id: chat.id,
      currentLeafId: chat.currentLeafId,
    })
    .from(chat)
    .where(eq(chat.id, chatId))
    .limit(1);

  if (!chatRow) {
    return fail({
      code: ERROR_CODE.NOT_FOUND,
      message: "Chat not found",
    });
  }

  if (!chatRow.currentLeafId) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: "No Messages To Compact",
    });
  }

  const thread = await loadThreadFromDb(
    chatId,
    chatRow.currentLeafId,
    session.user.id,
    { resolveImages: false },
  );

  let resolved: Awaited<ReturnType<typeof resolveProvider>>;
  try {
    resolved = modelId
      ? await resolveProvider(session.user.id, modelId)
      : await resolveDefaultChatProvider(session.user.id);
  } catch (err) {
    if (err instanceof AppException) {
      return fail(err.error);
    }
    if (
      err instanceof ProviderKeyCorruptedError ||
      err instanceof ProviderNotConfiguredError
    ) {
      return fail({ code: err.code, message: err.message });
    }
    throw err;
  }

  let result: Awaited<ReturnType<typeof compactChatThread>>;
  try {
    result = await compactChatThread({
      chatId,
      thread,
      resolved,
      auto: false,
      expectedLeafId: chatRow.currentLeafId,
    });
  } catch (err) {
    if (err instanceof AppException) {
      return fail(err.error);
    }
    throw err;
  }

  return ok({
    message: mapMessageFromDb(result.message, []),
    compactedCount: result.compactedCount,
    originalTokens: result.originalTokens,
    compactedTokens: result.compactedTokens,
  });
});
