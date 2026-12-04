import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Error thrown when an API provider rate limit has been exceeded.
 * Indicates the request should be retried after a delay specified by retryAfter.
 *
 * @see Use for implementing exponential backoff retry strategies
 * @author Maruf Bepary
 */
export class RateLimitError extends Error {
  readonly code = ERROR_CODE.RATE_LIMIT;
  readonly status = 429;
  readonly isRetryable = true;
  readonly retryAfter?: number;

  constructor(message: string, retryAfter?: number) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfter = retryAfter;
  }
}
