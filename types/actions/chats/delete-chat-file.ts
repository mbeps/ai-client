import type { z } from "zod";
import type { deleteChatFileSchema } from "@/schemas/chat/delete-chat-file";

/** Result returned after deleting a file attached to a chat message. */
export interface DeleteChatFileResult {
  freedBytes: number;
  metadata: string | null;
  content: string | null;
  metadataChanged: boolean;
  contentChanged: boolean;
}

/** Validated input for deleting a file from a chat message. */
export type DeleteChatFileInput = z.infer<typeof deleteChatFileSchema>;
