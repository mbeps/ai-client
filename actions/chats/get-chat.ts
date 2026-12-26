"use server";

import { and, asc, eq, getTableColumns } from "drizzle-orm";
import { getBuiltInAgentById } from "@/config/built-in-agents";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { user } from "@/drizzle/schemas/auth-schema";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { accessibleWhere } from "@/lib/permissions/accessible-where";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { ChatWithMessages } from "@/types/chat/chat-with-messages";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Fetches a single chat with all messages and attachments for the authenticated user.
 * Performs left joins to optionally include project and assistant names (scoped to the
 * chat owner), excluding large prompt fields to minimise network payload.
 * Runs on server only; enforces read access via `requireAccess`.
 *
 * @param chatId - The UUID of the chat to retrieve; must be accessible to the authenticated user.
 * @returns Result containing chat row with nested messages array and attachments array, plus optional project/assistant metadata.
 */
export const getChat = defineAction(
  async (chatId: string): Promise<Result<ChatWithMessages, CommonError>> => {
    const session = await requireSession();
    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      chatId,
      "read",
    );
    if (!accessResult.ok) {
      return accessResult;
    }
    const { role, ownerId } = accessResult.value;

    const [[chatRow], messages, attachments] = await Promise.all([
      db
        .select({
          chat: chat,
          projectName: project.name,
          agentName: agent.name,
          ownerName: user.name,
        })
        .from(chat)
        .leftJoin(
          project,
          and(
            eq(chat.projectId, project.id),
            accessibleWhere("project", ownerId, "read"),
          ),
        )
        .leftJoin(
          agent,
          and(
            eq(chat.agentId, agent.id),
            accessibleWhere("agent", ownerId, "read"),
          ),
        )
        .leftJoin(user, eq(user.id, chat.userId))
        .where(eq(chat.id, chatId)),
      db
        .select()
        .from(message)
        .where(eq(message.chatId, chatId))
        .orderBy(asc(message.createdAt)),
      db
        .select(getTableColumns(attachment))
        .from(attachment)
        .innerJoin(message, eq(attachment.messageId, message.id))
        .where(eq(message.chatId, chatId)),
    ]);

    if (!chatRow) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    const builtInAgent = chatRow.chat.agentId
      ? getBuiltInAgentById(chatRow.chat.agentId)
      : undefined;
    const resolvedAgentName =
      chatRow.agentName ?? builtInAgent?.name ?? undefined;

    return ok({
      ...chatRow.chat,
      messages,
      attachments,
      projectName: chatRow.projectName ?? undefined,
      agentName: resolvedAgentName,
      ...(role !== "owner"
        ? {
            access: {
              role,
              ownerId,
              ownerName: chatRow.ownerName ?? "Unknown",
            },
          }
        : {}),
    });
  },
);
