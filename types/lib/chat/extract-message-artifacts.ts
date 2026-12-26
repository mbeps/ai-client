import type { Message } from "@/types/message/message";

/** Minimal message shape required to extract artifacts. */
export type MessageArtifactTarget = Pick<Message, "id"> & {
  content?: string;
  metadata?: Message["metadata"];
  role?: Message["role"];
};
