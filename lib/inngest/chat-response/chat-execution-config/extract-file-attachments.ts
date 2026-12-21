/**
 * Extracts valid file attachment metadata with storage keys from chat history.
 *
 * @param thread - Array of chat messages in the conversation
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function extractFileAttachments(
  thread: Array<{
    attachments?: Array<{ name: string; key: string; type?: string }>;
  }>,
) {
  return thread
    .flatMap((m) => m.attachments ?? [])
    .map((a) => ({ name: a.name, key: a.key, type: a.type }))
    .filter((a) => a.key);
}
