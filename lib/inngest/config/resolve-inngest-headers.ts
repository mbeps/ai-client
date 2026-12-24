import { resolveInngestSigningKey } from "@/lib/inngest/config/resolve-inngest-signing-key";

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
