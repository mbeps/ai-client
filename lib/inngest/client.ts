import { Inngest } from "inngest";
import { extendedTracesMiddleware } from "inngest/experimental";
import { env } from "@/config/env";
import { isDevMode } from "@/lib/inngest/config/is-dev-mode";
import { resolveInngestEventKey } from "@/lib/inngest/config/resolve-inngest-event-key";
import { resolveInngestSigningKey } from "@/lib/inngest/config/resolve-inngest-signing-key";

const isDev = isDevMode();

/**
 * Central Inngest client instance for ai-client application.
 * Configured for durable background jobs, workflow execution, and realtime streaming.
 * Uses `behaviour: "off"` so `@vercel/otel` owns the global TracerProvider and exports
 * Inngest spans via `InngestSpanProcessor` in `instrumentation.ts`.
 */
export const inngest = new Inngest({
  id: "ai-client",
  isDev,
  baseUrl:
    env.INNGEST_BASE_URL || (isDev ? "http://127.0.0.1:8288" : undefined),
  eventKey: resolveInngestEventKey(),
  signingKey: resolveInngestSigningKey(),
  middleware: [extendedTracesMiddleware({ behaviour: "off" })],
});
