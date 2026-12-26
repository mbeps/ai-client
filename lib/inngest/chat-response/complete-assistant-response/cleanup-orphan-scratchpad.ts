import { hasExistingAssistantMessage } from "@/lib/chat/has-existing-assistant-message";
import { getLogger } from "@/lib/logger";
import { deleteScratchpadFiles } from "@/lib/subagents/delete-scratchpad-files";

const log = getLogger(["app", "inngest", "chat", "response"]);

/**
 * Deletes scratchpad files for an assistant message if the message no longer exists.
 * Guards against concurrent chat deletions leaving orphan scratchpad artefacts in storage.
 *
 * @param chatId - Chat containing the message
 * @param userMessageId - Parent user message identifier
 * @param assistantMessageId - Assistant message identifier to check and clean up
 * @param logOnDelete - Whether to emit an info log when the message is missing
 * @returns `true` if the assistant message still exists, `false` otherwise
 * @author Maruf Bepary
 */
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
