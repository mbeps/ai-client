import { env } from "@/config/env";

/**
 * Timeout in milliseconds for Inngest dev server and cloud API requests.
 */
export const HTTP_TIMEOUT_MS = 3000;

/**
 * Determines whether the service is executing in development mode.
 */
export function isDevMode(): boolean {
  return Boolean(
    env.INNGEST_DEV === "1" ||
      env.INNGEST_DEV === "true" ||
      env.NODE_ENV !== "production" ||
      !env.INNGEST_SIGNING_KEY ||
      env.INNGEST_SIGNING_KEY === "local",
  );
}

/**
 * Resolves Inngest signing key, omitting "local" placeholders.
 *
 * @returns Production signing key or undefined in dev/local mode
 */
export function resolveInngestSigningKey(): string | undefined {
  if (!env.INNGEST_SIGNING_KEY || env.INNGEST_SIGNING_KEY === "local") {
    return undefined;
  }
  return env.INNGEST_SIGNING_KEY;
}

/**
 * Resolves Inngest event key, omitting "local" placeholders.
 *
 * @returns Production event key or undefined in dev/local mode
 */
export function resolveInngestEventKey(): string | undefined {
  if (!env.INNGEST_EVENT_KEY || env.INNGEST_EVENT_KEY === "local") {
    return undefined;
  }
  return env.INNGEST_EVENT_KEY;
}

/**
 * Resolves the Inngest API base URL for REST v2 queries.
 * Trims trailing slashes and removes accidental serve endpoint paths (/api/inngest).
 *
 * @returns Base URL without trailing slash or serve endpoint suffix
 */
export function resolveInngestApiBaseUrl(): string {
  const base =
    env.INNGEST_BASE_URL ||
    (isDevMode() ? "http://127.0.0.1:8288" : "https://api.inngest.com");
  return base
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/api\/inngest$/, "")
    .replace(/\/+$/, "");
}

/**
 * Constructs standard headers for Inngest REST v2 and v1 requests.
 * Includes Bearer Authorization header only when a non-local signing key is configured.
 *
 * @returns Header dictionary
 */
export function resolveInngestHeaders(): Record<string, string> {
  const signingKey = resolveInngestSigningKey();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (signingKey) {
    headers.Authorization = `Bearer ${signingKey}`;
  }
  return headers;
}
