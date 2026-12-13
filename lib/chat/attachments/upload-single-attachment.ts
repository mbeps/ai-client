import { toast } from "sonner";
import { uploadAttachment } from "@/actions/attachments/upload-attachment";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "chat", "attachments"]);

import type { Attachment } from "@/types/attachment/attachment";

/**
 * Uploads a single attachment by building the FormData and calling the server action.
 *
 * @param attachment - The attachment to upload (must have rawFile or dataUrl).
 * @param messageId - The message ID to associate the upload with.
 * @returns The uploaded attachment with its S3 key populated, or null on failure.
 */
export async function uploadSingleAttachment(
  attachment: Attachment,
  messageId: string,
): Promise<Attachment | null> {
  try {
    const formData = new FormData();
    let blob: Blob;
    if (attachment.rawFile) {
      blob = attachment.rawFile;
    } else {
      if (!attachment.dataUrl || !/^(data|blob):/i.test(attachment.dataUrl)) {
        throw new Error("Attachment has no valid file or data URL");
      }
      const response = await fetch(attachment.dataUrl);
      blob = await response.blob();
    }
    const file = new File([blob], attachment.name, {
      type: attachment.mimeType,
    });
    formData.append("file", file);
    formData.append("messageId", messageId);
    formData.append("attachmentId", attachment.id);
    if (attachment.extractedText) {
      formData.append("extractedText", attachment.extractedText);
    }

    const res = await uploadAttachment(formData);
    if (!res.ok) {
      log.error("Attachment upload failed: {error}", {
        error: res.error.message,
      });
      toast.error(res.error.message);
      return null;
    }
    const data = res.value;
    // Strip client-side blobs once the S3 key exists — the UI preview only
    // needs dataUrl pre-upload, and rawFile/dataUrl must not leak into
    // persisted messages or store state.
    const { rawFile: _rawFile, ...rest } = attachment;
    // ponytail: dataUrl is required on Attachment (shared type), so an empty
    // string is used as the "stripped" sentinel instead of omitting the field.
    return { ...rest, dataUrl: "", key: data.key };
  } catch (err) {
    log.error("Attachment upload failed: {error}", {
      error: err instanceof Error ? err.message : String(err),
    });
    toast.error(
      `Failed to upload "${attachment.name}". It will not be sent to the AI.`,
    );
    return null;
  }
}
