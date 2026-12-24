import { z } from "zod";

export const deleteChatFileSchema = z
  .object({
    chatId: z.uuid(),
    messageId: z.string().min(1).max(128),
    attachmentId: z.uuid().optional(),
    url: z.string().min(1).max(4096).optional(),
  })
  .refine((data) => Boolean(data.attachmentId || data.url), {
    message: "Either attachmentId or url is required",
  });
