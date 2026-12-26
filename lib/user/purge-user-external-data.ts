import { abortChatStream } from "@/lib/chat/abort-chat-stream";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { deletePointsByKbIds } from "@/lib/rag/qdrant/delete-points-by-kb-ids";
import { deleteObjects } from "@/lib/storage/delete-object";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import type { UserExternalRefsSnapshot } from "@/types/lib/user/user-external-refs";

const log = getLogger(["app", "user", "purge-external"]);

/**
 * Builds Inngest cancellation events for all active background jobs owned by a purged user.
 *
 * @param snapshot - Snapshot of the user's active external job and resource references
 * @returns Array of typed Inngest cancel events
 */
function buildInngestCancelEvents(snapshot: UserExternalRefsSnapshot) {
  return [
    ...snapshot.activeWorkflowRunIds.map((runId) => ({
      name: "workflows/run.cancel" as const,
      data: { runId },
    })),
    ...snapshot.activeTranslationIds.map((translationId) => ({
      name: "workflows/translate.cancel" as const,
      data: { translationId },
    })),
    ...snapshot.activeReindexKbIds.map((kbId) => ({
      name: "knowledgebase/reindex.cancel" as const,
      data: { kbId },
    })),
    ...snapshot.activeDocumentIngestTargets.map(({ documentId, kbId }) => ({
      name: "knowledgebase/document.cancel" as const,
      data: { documentId, kbId },
    })),
  ];
}

/**
 * Best-effort cleanup executed after a user row is deleted from PostgreSQL.
 * Cancels active Inngest jobs, sweeps ref-counted S3 attachment keys (preserving
 * shared/forked blobs referenced by other users), deletes Qdrant KB vectors, and
 * removes KB document/sidecar objects from S3.
 */
export async function purgeUserExternalData(
  snapshot: UserExternalRefsSnapshot,
): Promise<void> {
  for (const chatId of snapshot.activeChatIds) {
    await abortChatStream(chatId, snapshot.userId).catch((err) => {
      log.warn("Failed to abort active chat stream during account deletion", {
        userId: snapshot.userId,
        chatId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  const cancelEvents = buildInngestCancelEvents(snapshot);
  if (cancelEvents.length > 0) {
    await inngest.send(cancelEvents).catch((err) => {
      log.warn("Failed to emit Inngest cancel events during account deletion", {
        userId: snapshot.userId,
        eventCount: cancelEvents.length,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  await sweepOrphanedAttachmentKeys(snapshot.attachmentKeys);

  if (snapshot.kbIds.length > 0) {
    try {
      await deletePointsByKbIds(snapshot.kbIds);
    } catch (err) {
      log.warn("Failed to delete Qdrant points during account deletion", {
        userId: snapshot.userId,
        kbCount: snapshot.kbIds.length,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (snapshot.kbS3Keys.length > 0) {
    await deleteObjects(snapshot.kbS3Keys);
  }
}
