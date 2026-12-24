import type { Attachment } from "@/types/db/chat-schema";

/**
 * Represents authorized attachment context.
 *
 * @author Maruf Bepary
 */
export interface AuthorizedAttachmentContext {
  userId: string;
  attachment: Attachment;
}
