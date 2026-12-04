/**
 * Normalizes rate limit messages from various providers into a user-friendly format. Includes specific handling for OpenRouter free models and general fallback.
 *
 * @param error - Target error
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function normalizeRateLimitMessage(error: unknown): string {
  const err = error as
    | {
        message?: unknown;
        responseBody?: unknown;
        lastError?: { message?: unknown; responseBody?: unknown };
      }
    | null
    | undefined;
  const candidates = [
    err?.message,
    err?.responseBody,
    err?.lastError?.message,
    err?.lastError?.responseBody,
  ]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .join("\n");

  // OpenRouter Free Model Limit
  // Pattern: "You have reached your daily limit for free-models-per-day"
  if (candidates.includes("free-models-per-day")) {
    return "You've reached the daily limit for free models on OpenRouter. Add credits to your OpenRouter account or switch to a non-free model to continue.";
  }

  return "You've been rate limited by the AI provider. Please wait a moment or try again later.";
}
