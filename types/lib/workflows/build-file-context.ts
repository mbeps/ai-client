import type { Attachment } from "@/types/db/chat-schema";

/** Result of `buildFileContext`. */
export type FileContextResult = {
  fileContext: string;
  attachmentRows: Attachment[];
};
