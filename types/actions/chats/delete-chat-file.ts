import type { z } from "zod";
import type { deleteChatFileSchema } from "@/schemas/chat/delete-chat-file";

export interface DeleteChatFileResult {
  freedBytes: number;
  metadata: string | null;
  content: string | null;
  metadataChanged: boolean;
  contentChanged: boolean;
}

export type DeleteChatFileInput = z.infer<typeof deleteChatFileSchema>;
