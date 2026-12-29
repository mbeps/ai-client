"use server";

import { requireSession } from "@/lib/auth/require-session";
import { chatAbortRegistry } from "@/lib/chat/chat-abort-registry";
import { defineAction } from "@/lib/factories/define-action";
import { fetchUserInngestRuns } from "@/lib/inngest/run-service/fetch-user-inngest-runs";
import { requireAccess } from "@/lib/permissions/require-access";
import { ok } from "@/lib/result/ok";

/**
 * Checks whether an Inngest background generation job is currently running
 * or queued for the specified chat across any collaborator.
 *
 * Used on client mount/rejoin to determine if a stream should be re-attached
 * after a page refresh.
 *
 *
 * @param chatId - Unique identifier of the chat session.
 * @returns Result containing boolean flag indicating if chat generation is active/queued.
 * @author Maruf Bepary
 */
export const isChatGenerating = defineAction(async (chatId: string) => {
  const session = await requireSession();
  const access = await requireAccess(session.user.id, "chat", chatId, "read");
  if (!access.ok) return access;
  if (chatAbortRegistry.has(chatId)) return ok(true);

  const result = await fetchUserInngestRuns(session.user.id, {
    status: ["RUNNING", "QUEUED"],
    limit: 5,
    chatId,
    anyUser: true,
  });
  if (!result.ok) return result;
  return ok(
    result.value.some((job) => job.type === "chat" && job.entityId === chatId),
  );
});
