import type { Message } from "@/types/message/message";

/** Minimal message shape required to extract downloadable items. */
export type MessageDownloadTarget = Pick<Message, "id"> & {
  content?: string;
  metadata?: Message["metadata"];
  role?: Message["role"];
  createdAt?: Date | string;
};
