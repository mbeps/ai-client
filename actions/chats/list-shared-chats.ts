"use server";

import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { listSharedRows } from "@/lib/permissions/list-shared-rows";
import { ok } from "@/lib/result/ok";
import type { ChatRow } from "@/types/chat/chat-row";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Lists chats that other users have shared with the authenticated user,
 * excluding workflow-scoped builder chats. Ordered by most recently updated first.
 *
 * @returns Result containing shared chat rows annotated with `access` metadata.
 */
export const listSharedChats = defineAction(
  async (): Promise<Result<ChatRow[], CommonError>> => {
    const session = await requireSession();
    const shared = await listSharedRows("chat", session.user.id);

    const rows = shared
      .map(({ entity, access }) => ({
        ...(entity as unknown as ChatRow),
        access,
      }))
      .filter((row) => row.workflowId === null)
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );

    return ok(rows);
  },
);
