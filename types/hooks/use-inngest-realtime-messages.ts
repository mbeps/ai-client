import type { useRealtime } from "inngest/react";

/**
 * Configuration for subscribing to an Inngest Realtime channel with O(Δ)
 * cursor ingestion, WeakSet deduplication, and stable callback forwarding.
 */
export interface UseInngestRealtimeMessagesParams<
  TEvent,
  TChannel extends NonNullable<Parameters<typeof useRealtime>[0]["channel"]>,
  TTopics extends readonly string[],
> {
  /** Stable identifier used to reset the ingestion cursor on channel switches. */
  channelKey: string;
  /** Inngest Realtime channel instance, or `undefined` when unavailable. */
  channel: TChannel | undefined;
  /** Topic names to subscribe to on `channel`. */
  topics: TTopics;
  /** Async token fetcher passed to `useRealtime`. */
  token: () => Promise<unknown>;
  /** Whether the realtime subscription should be active. */
  enabled: boolean;
  /** Invoked once per newly received message payload. Stored in a ref so callers need not memoize. */
  onEvent: (event: TEvent) => void;
  /** Optional callback triggered when token fetching fails with a 401/403/404 access error. */
  onAccessDenied?: () => void;
}
