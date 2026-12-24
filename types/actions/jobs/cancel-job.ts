/**
 * Options for cancelling an Inngest background job run with dual-layer abort.
 */
export interface CancelJobOptions {
  /** Optional chat ID to abort in-memory streaming and dispatch `chat/response.cancel`. */
  chatId?: string;
  /** Optional workflow run ID to mark failed in DB and emit cancellation. */
  workflowRunId?: string;
  /** Optional translation ID to mark failed in DB on cancellation. */
  translationId?: string;
}
