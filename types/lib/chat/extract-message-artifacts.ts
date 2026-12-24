import type { Message } from "@/types/message/message";

export type MessageArtifactTarget = Pick<Message, "id"> & {
  content?: string;
  metadata?: Message["metadata"];
  role?: Message["role"];
};
