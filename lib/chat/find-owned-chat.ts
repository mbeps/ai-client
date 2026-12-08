import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { chat } from "@/drizzle/schemas/chat-schema";

/**
 * Verifies that a chat exists and is owned by the specified user.
 *
 * @param chatId - Chat UUID
 * @param userId - Authenticated user ID
 * @returns `{ id }` if owned by the user, otherwise `null`
 * @author Maruf Bepary
 */
export async function findOwnedChat(
  chatId: string,
  userId: string,
): Promise<{ id: string } | null> {
  const [row] = await db
    .select({ id: chat.id })
    .from(chat)
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .limit(1);

  return row ?? null;
}
