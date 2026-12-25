"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { message } from "@/drizzle/schemas/chat-schema";
import { subagentScratchpad } from "@/drizzle/schemas/subagent-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { ScratchpadFile } from "@/types/actions/subagents/get-scratchpad";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const scratchpadIdSchema = z
  .string()
  .max(128)
  .refine((val) => !val.includes("\0"), "Invalid identifier");

const getScratchpadInputSchema = z.object({
  chatIdOrMessageId: scratchpadIdSchema,
  messageId: scratchpadIdSchema.optional(),
  options: z
    .object({
      summaryOnly: z.boolean().optional(),
    })
    .optional(),
});

/**
 * Server action to fetch all scratchpad files for a specific assistant message.
 * Enforces authenticated session and user ownership of the parent chat.
 *
 * @param chatIdOrMessageId - Either the chatId (when messageId is supplied) or the messageId alone
 * @param messageId - Optional assistant message UUID if chatId was provided as first argument
 * @returns Result wrapping array of scratchpad records associated with the message
 * @author Maruf Bepary
 */
export const getScratchpadFilesAction = defineAction(
  async (
    chatIdOrMessageId: string,
    messageId?: string,
    options?: { summaryOnly?: boolean },
  ): Promise<Result<ScratchpadFile[], CommonError>> => {
    const session = await requireSession();
    const userId = session.user.id;

    const parsed = getScratchpadInputSchema.safeParse({
      chatIdOrMessageId,
      messageId,
      options,
    });
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid scratchpad request parameters.",
      });
    }

    let effectiveChatId: string | null = null;
    let effectiveMessageId: string | null = null;

    if (parsed.data.messageId !== undefined) {
      effectiveChatId = parsed.data.chatIdOrMessageId;
      effectiveMessageId = parsed.data.messageId;
    } else {
      // 1-argument mode: backward compatibility
      effectiveMessageId = parsed.data.chatIdOrMessageId;
    }

    // If effectiveMessageId is "streaming" or empty, return [] safely without error
    if (!effectiveMessageId || effectiveMessageId === "streaming") {
      return ok([]);
    }

    if (effectiveChatId) {
      const access = await requireAccess(
        userId,
        "chat",
        effectiveChatId,
        "read",
      );
      if (!access.ok) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Chat not found or access denied.",
        });
      }
    } else {
      // 1-argument mode: resolve chatId via message, then verify shared read access.
      const [msg] = await db
        .select({
          id: message.id,
          chatId: message.chatId,
        })
        .from(message)
        .where(eq(message.id, effectiveMessageId))
        .limit(1);

      if (!msg) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Message not found or access denied.",
        });
      }
      const access = await requireAccess(userId, "chat", msg.chatId, "read");
      if (!access.ok) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Message not found or access denied.",
        });
      }
      effectiveChatId = msg.chatId;
    }

    const whereClause = and(
      eq(subagentScratchpad.chatId, effectiveChatId),
      eq(subagentScratchpad.messageId, effectiveMessageId),
    );

    const baseFields = {
      id: subagentScratchpad.id,
      filePath: subagentScratchpad.filePath,
      writtenByRole: subagentScratchpad.writtenByRole,
      version: subagentScratchpad.version,
      createdAt: subagentScratchpad.createdAt,
      updatedAt: subagentScratchpad.updatedAt,
    };

    const rows = options?.summaryOnly
      ? (
          await db
            .select(baseFields)
            .from(subagentScratchpad)
            .where(whereClause)
            .orderBy(subagentScratchpad.filePath)
        ).map((r) => ({ ...r, content: "" }))
      : await db
          .select({
            ...baseFields,
            content: subagentScratchpad.content,
          })
          .from(subagentScratchpad)
          .where(whereClause)
          .orderBy(subagentScratchpad.filePath);

    return ok(rows);
  },
);
