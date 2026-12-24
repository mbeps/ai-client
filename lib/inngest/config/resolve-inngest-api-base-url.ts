import { env } from "@/config/env";
import { isDevMode } from "@/lib/inngest/config/is-dev-mode";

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
