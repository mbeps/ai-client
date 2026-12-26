/**
 * Centralized timeout profiles for AI SDK execution loops and human approvals.
 * Kept safely below `app/api/inngest/route.ts`'s `maxDuration = 300` so runs
 * retain cleanup headroom to persist state and emit terminal events before hard-kill.
 */
export const EXECUTION_TIMEOUTS = {
  LLM_STREAM: {
    firstChunkMs: 180_000,
    stepMs: 260_000,
  },
  LLM_CLASSIFIER: {
    firstChunkMs: 60_000,
    stepMs: 120_000,
  },
  SUBAGENT_APPROVAL_MS: 240_000,
} as const;
