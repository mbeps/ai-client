import type { Attachment } from "@/types/attachment/attachment";

/**
 * Represents use chat attachments options.
 *
 * @author Maruf Bepary
 */
export interface UseChatAttachmentsOptions {
  initialAttachments?: Attachment[];
  supportsVision: boolean;
  onVisionUnsupported: () => void;
}
