// ponytail: in-memory sliding window, single-instance only — resets on
// deploy/restart and does not share state across replicas. Upgrade path:
// Redis-backed @upstash/ratelimit when running multi-instance.
/** ponytail: exported only for tests to assert key pruning. */
export const windows = new Map<string, number[]>();

const WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;
const EVICT_TARGET = Math.floor(MAX_KEYS * 0.9);
const SWEEP_COOLDOWN_MS = WINDOW_MS / 2;
let lastSweepAt = Number.NEGATIVE_INFINITY;

/**
 * Evicts the oldest tracked rate-limit bucket keys until map size is at or below `targetSize`.
 *
 * @param targetSize - Maximum number of keys to retain
 */
function evictOldestKeys(targetSize: number): void {
  for (const oldestKey of windows.keys()) {
    if (windows.size <= targetSize) break;
    windows.delete(oldestKey);
  }
}

/**
 * Prunes expired timestamps from all tracked rate-limit buckets and caps total key count.
 *
 * @param now - Current epoch timestamp in milliseconds
 */
function sweepRateLimitWindows(now: number): void {
  lastSweepAt = now;
  for (const [entryKey, entryTimestamps] of windows) {
    const active = entryTimestamps.filter((t) => now - t < WINDOW_MS);
    if (active.length === 0) {
      windows.delete(entryKey);
    } else if (active.length !== entryTimestamps.length) {
      windows.set(entryKey, active);
    }
  }

  if (windows.size >= MAX_KEYS) {
    evictOldestKeys(EVICT_TARGET);
  }
}

/**
 * In-memory sliding-window rate limiter keyed by arbitrary string.
 *
 * @param key - Unique bucket key, e.g. `chat:${userId}`.
 * @param limitPerMinute - Max requests allowed per 60s window.
 * @returns Whether the request is allowed; when blocked, seconds until retry.
 */
export function checkRateLimit(
  key: string,
  limitPerMinute: number,
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  if (!windows.has(key) && windows.size >= MAX_KEYS) {
    if (now - lastSweepAt >= SWEEP_COOLDOWN_MS) {
      sweepRateLimitWindows(now);
    } else {
      evictOldestKeys(MAX_KEYS - 1);
    }
  }
  const timestamps = (windows.get(key) ?? []).filter(
    (t) => now - t < WINDOW_MS,
  );

  if (timestamps.length === 0) {
    // Drop fully-expired keys so stale user entries don't accumulate forever.
    windows.delete(key);
  }

  if (timestamps.length >= limitPerMinute) {
    const oldest = timestamps[0] ?? now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((oldest + WINDOW_MS - now) / 1000),
      ),
    };
  }

  timestamps.push(now);
  windows.set(key, timestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}
