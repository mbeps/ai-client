import { toast } from "sonner";
import { cloneAttachmentsBatch } from "@/actions/attachments/clone-attachments-batch";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "chat", "attachments"]);

import type { Attachment } from "@/types/attachment/attachment";

/**
 * Clones existing attachment DB records for a new message.
 * Used during regeneration / branching where files already exist in S3.
 * Skips attachments that don't have a `key`.
 *
 * @param attachments - The list of attachments to clone.
 * @param newMessageId - The ID of the new message to associate with cloned attachments.
 * @returns The list of cloned attachments.
 */
export async function cloneAttachments(
  attachments: Attachment[],
  newMessageId: string,
): Promise<Attachment[]> {
  const attachmentsToClone = attachments.filter((att) => att.key);
  if (attachmentsToClone.length === 0) return [];

  try {
    const ids = attachmentsToClone.map((att) => att.id);
    const res = await cloneAttachmentsBatch(ids, newMessageId);
    if (!res.ok) {
      log.error("Attachment batch clone failed: {error}", {
        error: res.error.message,
      });
      toast.error(
        "Failed to clone attachments. They will not be sent to the AI.",
      );
      return [];
    }

    const results = res.value;

    return results.flatMap((result) => {
      const original =
        (result.sourceId
          ? attachmentsToClone.find((a) => a.id === result.sourceId)
          : undefined) ?? attachmentsToClone.find((a) => a.key === result.key);
      if (!original) return [];
      return [
        {
          ...original,
          id: result.id,
          key: result.key,
          extractedText: result.extractedText ?? original.extractedText,
        },
      ];
    });
  } catch (err) {
    log.error("Attachment batch clone failed: {error}", {
      error: err instanceof Error ? err.message : String(err),
    });
    toast.error(
      "Failed to clone attachments. They will not be sent to the AI.",
    );
    return [];
  }
}
