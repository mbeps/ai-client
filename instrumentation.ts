import type { Instrumentation } from "next";

let otelRegistered = false;

/**
 * Next.js instrumentation hook to configure LogTape logging and OpenTelemetry on server startup.
 * Runs once when a new Next.js server instance starts up.
 * All Node-only OTel imports are dynamic so Edge and client bundles stay isolated.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { configureLoggingSync } = await import("@/lib/logger");
  configureLoggingSync();

  if (otelRegistered) return;

  const { env } = await import("@/config/env");
  const { isDevMode } = await import("@/lib/inngest/config/is-dev-mode");

  const shouldExportOtlp = Boolean(
    env.OTEL_EXPORTER_OTLP_ENDPOINT || env.VERCEL,
  );
  if (!shouldExportOtlp && !isDevMode()) return;

  const [
    { registerOTel },
    { OpenTelemetry },
    { registerTelemetry },
    { PgInstrumentation },
    { AwsInstrumentation },
    { InngestSpanProcessor },
    { inngest },
  ] = await Promise.all([
    import("@vercel/otel"),
    import("@ai-sdk/otel"),
    import("ai"),
    import("@opentelemetry/instrumentation-pg"),
    import("@opentelemetry/instrumentation-aws-sdk"),
    import("inngest/experimental"),
    import("@/lib/inngest/client"),
  ]);

  registerOTel({
    serviceName: env.OTEL_SERVICE_NAME,
    instrumentations: [
      // Required to keep Next.js default fetch tracing (Qdrant REST, MCP, LLM HTTP)
      "auto",
      new PgInstrumentation(),
      new AwsInstrumentation({ suppressInternalInstrumentation: true }),
    ],
    // Omit "auto" when no OTLP endpoint or Vercel env is set to avoid localhost:4318 ECONNREFUSED spam
    spanProcessors: [
      ...(shouldExportOtlp ? (["auto"] as const) : []),
      new InngestSpanProcessor(inngest),
    ],
  });

  // Default options omit embedding/reranking/decision/extraction/header bodies for privacy
  registerTelemetry(new OpenTelemetry());
  otelRegistered = true;
}

/**
 * Global Next.js server error instrumentation hook.
 * Logs unhandled errors, request metadata, and digests across renders, API routes, and Server Actions.
 *
 * @param error - The caught exception or unhandled rejection
 * @param request - Request details (path, method, headers)
 * @param context - Routing context (routerKind, routePath, routeType)
 * @author Maruf Bepary
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getLogger } = await import("@/lib/logger");
    const log = getLogger(["app", "instrumentation"]);
    const digest = (error as { digest?: string })?.digest;
    log.error(
      "Server error caught by instrumentation (digest: {digest}, path: {path}, method: {method}, routeType: {routeType}): {error}",
      {
        digest,
        path: request.path,
        method: request.method,
        routeType: context.routeType,
        routePath: context.routePath,
        error: error instanceof Error ? (error.stack ?? error.message) : error,
      },
    );
  }
};
