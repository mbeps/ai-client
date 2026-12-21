import { env } from "@/config/env";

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
