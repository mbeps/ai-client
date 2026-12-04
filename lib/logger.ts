import {
  configureSync,
  getAnsiColorFormatter,
  getConsoleSink,
  getLogger as getLogTapeLogger,
  type LogLevel,
} from "@logtape/logtape";
import { env } from "@/config/env";

let initialized = false;

const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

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

  const envRecord = env as unknown as Record<string, unknown>;
  const isTest =
    typeof process !== "undefined" &&
    (envRecord?.NODE_ENV === "test" || Boolean(envRecord?.VITEST));

  const logLevel =
    typeof process !== "undefined" && typeof envRecord?.LOG_LEVEL === "string"
      ? (envRecord.LOG_LEVEL as LogLevel)
      : "info";

  try {
    configureSync({
      sinks: {
        console: getConsoleSink({
          formatter: consoleFormatter,
          // Non-blocking in runtime to never stall requests; synchronous in tests to avoid runner teardown races
          nonBlocking: !isTest,
        }),
      },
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
          sinks: ["console"],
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
 * Async entry point for application startup (optional instrumentation hook).
 */
export async function configureLogging(): Promise<void> {
  configureLoggingSync();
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

/**
 * Backward-compatible facade delegating to LogTape's root app logger.
 * Preserves legacy callsites while core modules migrate to domain-scoped getLogger.
 */
export const logger = {
  debug: (
    msg: string,
    ctx?: Record<string, unknown>,
    _userId?: string,
    _traceId?: string,
  ) => {
    getLogger(["app"]).debug(msg, ctx ?? {});
  },
  info: (
    msg: string,
    ctx?: Record<string, unknown>,
    _userId?: string,
    _traceId?: string,
  ) => {
    getLogger(["app"]).info(msg, ctx ?? {});
  },
  warn: (
    msg: string,
    ctx?: Record<string, unknown>,
    _userId?: string,
    _traceId?: string,
  ) => {
    getLogger(["app"]).warn(msg, ctx ?? {});
  },
  error: (
    msg: string,
    err?: unknown,
    ctx?: Record<string, unknown>,
    _userId?: string,
    _traceId?: string,
  ) => {
    const errorDetails =
      err instanceof Error
        ? { message: err.message, stack: err.stack, ...ctx }
        : err !== undefined
          ? { error: err, ...ctx }
          : (ctx ?? {});
    getLogger(["app"]).error(msg, errorDetails);
  },
  audit: (
    action: string,
    metadata: { userId: string; [key: string]: unknown },
    _traceId?: string,
  ) => {
    getLogger(["app", "audit"]).info("Audit: {action}", {
      action,
      ...metadata,
    });
  },
};
