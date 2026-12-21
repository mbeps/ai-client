import { hasExistingAssistantMessage } from "@/lib/chat/has-existing-assistant-message";
import { getLogger } from "@/lib/logger";
import { deleteScratchpadFiles } from "@/lib/subagents/delete-scratchpad-files";

const log = getLogger(["app", "inngest", "chat", "response"]);

export async function cleanupOrphanScratchpadIfMissing(
  chatId: string,
  userMessageId: string,
  assistantMessageId: string,
  logOnDelete = false,
): Promise<boolean> {
  const exists = await hasExistingAssistantMessage(
    chatId,
    userMessageId,
    assistantMessageId,
  );
  if (!exists) {
    if (logOnDelete) {
      log.info(
        "Chat was deleted concurrently; skipping completion emit (chatId: {chatId})",
        { chatId },
      );
    }
    await deleteScratchpadFiles(assistantMessageId);
  }
  return exists;
}

