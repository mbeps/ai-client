/**
 * Module-level cache tracking chat IDs whose initial messages have been dispatched.
 * Prevents duplicate dispatch when users navigate back/forward in browser history.
 */
export const handledInitialChatIds = new Set<string>();

/**
 * Clears the module-level initial chat dispatch cache (e.g. on sign-out).
 */
export function clearHandledInitialChatIds(): void {
  handledInitialChatIds.clear();
}
