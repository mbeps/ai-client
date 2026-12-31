import {
  configureSync,
  getAnsiColorFormatter,
  getConsoleSink,
  getLogger as getLogTapeLogger,
  type LogLevel,
  type Sink,
} from "@logtape/logtape";
import { getOpenTelemetrySink } from "@logtape/otel";
import { env } from "@/config/env";

let initialized = false;

const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

/**
 * Serializes structured log properties as dimmed inline JSON, safely normalizing `Error` instances.
 *
 * @param properties - Structured metadata attached to a log record
 * @returns Dimmed JSON suffix string, or empty string when absent or unserializable
 */
function formatProperties(properties: Record<string, unknown>): string {
  const keys = Object.keys(properties);
  if (keys.length === 0) return "";
  try {
    const serialized = JSON.stringify(properties, (_key, value) =>
      value instanceof Error
        ? { name: value.name, message: value.message, stack: value.stack }
        : value,
    );
    return ` ${DIM}${serialized}${RESET}`;
  } catch {
    return "";
  }
}

/**
 * ANSI console formatter with aligned columns, generous spacing, and subtle delimiters.
 */
const consoleFormatter = getAnsiColorFormatter({
  timestamp: "time",
  level: "FULL",
  categoryStyle: "dim",
  timestampStyle: "dim",
  format({ timestamp, level, category, message, record }) {
    // 1. Join category parts with a middle dot and pad to 24 characters
    const rawCategory = record.category.join("·");
    const padLength = Math.max(0, 24 - rawCategory.length);
    const paddedCategory = category + " ".repeat(padLength);

    // 2. Pad level string to 7 characters (longest is "WARNING")
    // Use record.level (unformatted string) to calculate padding, ignoring ANSI escape sequences
    const levelStr = record.level.toUpperCase();
    const levelPad = " ".repeat(Math.max(0, 7 - levelStr.length));

    const propsSuffix = formatProperties(record.properties);

    // 3. Assemble aligned row
    return `${timestamp}  ${level}${levelPad}  ${paddedCategory}  ${DIM}│${RESET}  ${message}${propsSuffix}`;
  },
});

/**
 * Synchronously configures the LogTape logging system with non-blocking console sink.
 */
export function configureLoggingSync(): void {
  if (initialized) return;

  const isTest = env.NODE_ENV === "test" || Boolean(env.VITEST);

  const logLevel: LogLevel =
    typeof env.LOG_LEVEL === "string" ? env.LOG_LEVEL : "info";

  const useOtelSink = !isTest && Boolean(env.OTEL_EXPORTER_OTLP_ENDPOINT);
  const sinks: Record<string, Sink> = {
    console: getConsoleSink({
      formatter: consoleFormatter,
      // Non-blocking in runtime to never stall requests; synchronous in tests to avoid runner teardown races
      nonBlocking: !isTest,
    }),
  };
  if (useOtelSink) {
    sinks.otel = getOpenTelemetrySink({
      serviceName: env.OTEL_SERVICE_NAME,
      exceptionAttributes: "semconv",
    });
  }

  try {
    configureSync({
      sinks,
      loggers: [
        // Silence LogTape internal meta logger diagnostic notice
        {
          category: ["logtape", "meta"],
          lowestLevel: "warning",
          sinks: ["console"],
        },
        // Root application logger
        {
          category: ["app"],
          lowestLevel: logLevel,
          sinks: useOtelSink ? ["console", "otel"] : ["console"],
        },
      ],
    });
  } catch {
    // Absorb "Already configured" errors if LogTape was initialized earlier in process
  }

  initialized = true;

  // Route AI SDK warnings through LogTape instead of unformatted process.emitWarning
  const aiWarningLog = getLogTapeLogger(["app", "ai", "warnings"]);
  (globalThis as unknown as Record<string, unknown>).AI_SDK_LOG_WARNINGS = ({
    warnings,
    provider,
    model,
  }: {
    warnings: Array<{ type?: string; [key: string]: unknown }>;
    provider?: string;
    model?: string;
  }) => {
    const resolvedProvider = provider ?? "unknown";
    const resolvedModel = model ?? "unknown";
    for (const w of warnings) {
      if (w.type === "compatibility") {
        aiWarningLog.debug(
          "AI SDK compatibility warning ({provider}/{model}): {feature} - {details}",
          {
            provider: resolvedProvider,
            model: resolvedModel,
            feature: w.feature ?? "unknown",
            details: w.details ?? "",
          },
        );
      } else {
        const featureText = w.feature
          ? w.details
            ? `${w.feature} - ${w.details}`
            : w.feature
          : undefined;
        aiWarningLog.warn("AI SDK warning ({provider}/{model}): {message}", {
          provider: resolvedProvider,
          model: resolvedModel,
          message: w.message ?? featureText ?? String(w),
        });
      }
    }
  };
}

/**
 * Export getLogger from LogTape, guaranteeing the logging system is configured.
 *
 * @param args - Target args
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function getLogger(
  ...args: Parameters<typeof getLogTapeLogger>
): ReturnType<typeof getLogTapeLogger> {
  if (!initialized) {
    configureLoggingSync();
  }
  return getLogTapeLogger(...args);
}
