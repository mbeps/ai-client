import type { Message } from "@/types/message/message";

export type MessageDownloadTarget = Pick<Message, "id"> & {
  content?: string;
  metadata?: Message["metadata"];
  role?: Message["role"];
  createdAt?: Date | string;
};
