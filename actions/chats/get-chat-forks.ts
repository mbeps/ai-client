"use server";

import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { chat } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { accessibleWhere } from "@/lib/permissions/accessible-where";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { ChatForkNode } from "@/types/chat/chat-fork";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

// ponytail: caps returned fork family rows at 200; switch to lazy subtree loading if fork groups exceed 200 chats.
const MAX_FORK_GROUP_ROWS = 200;

const forkNodeSelection = {
  id: chat.id,
  title: chat.title,
  projectId: chat.projectId,
  agentId: chat.agentId,
  forkedFromChatId: chat.forkedFromChatId,
  forkedFromMessageId: chat.forkedFromMessageId,
  forkGroupId: chat.forkGroupId,
  createdAt: chat.createdAt,
  updatedAt: chat.updatedAt,
};

/**
 * Fetches all chats belonging to the same fork lineage group as the given chat.
 * Standalone chats with no forkGroupId return a single-element array.
 */
export const getChatForks = defineAction(
  async (chatId: string): Promise<Result<ChatForkNode[], CommonError>> => {
    const session = await requireSession();

    const parsedChatId = z.uuid().safeParse(chatId);
    if (!parsedChatId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid input",
      });
    }

    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      parsedChatId.data,
      "read",
    );
    if (!accessResult.ok) {
      return accessResult;
    }

    const [source] = await db
      .select({
        ...forkNodeSelection,
        workflowId: chat.workflowId,
      })
      .from(chat)
      .where(eq(chat.id, parsedChatId.data));

    if (!source) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    if (source.workflowId !== null) {
      return ok([]);
    }

    if (!source.forkGroupId) {
      const { workflowId: _workflowId, ...node } = source;
      return ok([node]);
    }

    const nodes = await db
      .select(forkNodeSelection)
      .from(chat)
      .where(
        and(
          eq(chat.forkGroupId, source.forkGroupId),
          accessibleWhere("chat", session.user.id, "read"),
          isNull(chat.workflowId),
        ),
      )
      .orderBy(asc(chat.createdAt))
      .limit(MAX_FORK_GROUP_ROWS);

    return ok(nodes);
  },
);
