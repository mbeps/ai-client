import { env } from "@/config/env";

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
