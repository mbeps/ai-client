"use server";

import { requireSession } from "@/lib/auth/require-session";
import { chatAbortRegistry } from "@/lib/chat/chat-abort-registry";
import { defineAction } from "@/lib/factories/define-action";
import { fetchUserInngestRuns } from "@/lib/inngest/run-service/fetch-user-inngest-runs";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "chats"]);

/**
 * Checks whether an Inngest background generation job is currently running
 * or queued for the specified chat across any collaborator.
 *
 * Used on client mount/rejoin to determine if a stream should be re-attached
 * after a page refresh.
 *
 * Invariant: Never throws to caller. Offline, error, or empty runs list returns ok(false).
 *
 * @param chatId - Unique identifier of the chat session.
 * @returns Result containing boolean flag indicating if chat generation is active/queued.
 * @author Maruf Bepary
 */
export const isChatGenerating = defineAction(
  async (chatId: string): Promise<Result<boolean, CommonError>> => {
    try {
      const session = await requireSession();

      const accessResult = await requireAccess(
        session.user.id,
        "chat",
        chatId,
        "read",
      );
      if (!accessResult.ok) {
        return ok(false);
      }

      if (chatAbortRegistry.has(chatId)) {
        return ok(true);
      }

      const result = await fetchUserInngestRuns(session.user.id, {
        status: ["RUNNING", "QUEUED"],
        limit: 5,
        chatId,
        anyUser: true,
      });

      if (!result.jobs || result.jobs.length === 0) {
        return ok(false);
      }

      return ok(
        result.jobs.some(
          (job) => job.type === "chat" && job.entityId === chatId,
        ),
      );
    } catch (err) {
      log.warn("Failed to check if chat is generating", { chatId, err });
      return ok(false);
    }
  },
);
