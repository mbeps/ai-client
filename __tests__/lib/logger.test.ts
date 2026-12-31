import { describe, expect, it, vi } from "vitest";
import { configureLoggingSync, getLogger } from "@/lib/logger";

vi.mock("@/config/env", () => ({
  env: {
    LOG_LEVEL: "debug",
    get NODE_ENV() {
      return process.env.NODE_ENV ?? "test";
    },
    get VITEST() {
      return process.env.VITEST;
    },
  },
}));

/**
 * Builds a LogTape mock with `getLogger` for domain-scoped calls.
 *
 * @param sink - Object whose debug/info/warn/error methods record calls.
 * @returns Mock module factory suitable for `vi.doMock`.
 */
const logTapeMock = (sink: Record<string, ReturnType<typeof vi.fn>>) => ({
  configureSync: vi.fn(),
  getAnsiColorFormatter: vi.fn(() => ({})),
  getConsoleSink: vi.fn(() => ({})),
  getLogger: vi.fn(() => sink),
});

describe("lib/logger", () => {
  it("synchronously configures logging without error", () => {
    expect(() => configureLoggingSync()).not.toThrow();
    expect(() => configureLoggingSync()).not.toThrow();
  });

  it("returns a functional LogTape logger from getLogger", () => {
    const log = getLogger(["app", "test"]);
    expect(log).toBeDefined();
    expect(typeof log.debug).toBe("function");
    expect(typeof log.info).toBe("function");
    expect(typeof log.warn).toBe("function");
    expect(typeof log.error).toBe("function");

    // Calling logging methods should not throw
    expect(() => log.debug("Test debug message")).not.toThrow();
    expect(() => log.info("Test info message with value {val}", { val: 42 })).not.toThrow();
    expect(() => log.info("Test info with Error", { err: new Error("x") })).not.toThrow();
    expect(() => log.warn("Test warn message")).not.toThrow();
    expect(() => log.error("Test error message: {err}", { err: "database failure" })).not.toThrow();

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => log.info("Circular props", circular)).not.toThrow();
  });

  it("handles configureSync throwing an error gracefully", async () => {
    vi.resetModules();
    vi.doMock("@logtape/logtape", async (importOriginal) => {
      const actual = await importOriginal<typeof import("@logtape/logtape")>();
      return {
        ...actual,
        configureSync: vi.fn(() => {
          throw new Error("Already configured");
        }),
      };
    });

    const { configureLoggingSync: freshConfigure } = await import("@/lib/logger");
    expect(() => freshConfigure()).not.toThrow();

    vi.doUnmock("@logtape/logtape");
    vi.resetModules();
  });

  it("defaults the log level to info when env.LOG_LEVEL is absent", async () => {
    vi.resetModules();
    vi.doMock("@/config/env", () => ({ env: {} }));
    const configureSync = vi.fn();
    vi.doMock("@logtape/logtape", () => {
      const sink = {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };
      const mock = logTapeMock(sink);
      return { ...mock, configureSync };
    });

    const { configureLoggingSync: freshConfigure } = await import(
      "@/lib/logger"
    );
    freshConfigure();

    // The `app` logger entry must fall back to the "info" default.
    const appLogger = configureSync.mock.calls[0][0].loggers.find(
      (l: { category: string[] }) => l.category.join() === "app",
    );
    expect(appLogger.lowestLevel).toBe("info");

    vi.doUnmock("@logtape/logtape");
    vi.doUnmock("@/config/env");
    vi.resetModules();
  });

  it("detects the test environment from VITEST alone, without NODE_ENV=test", async () => {
    // Vitest sets NODE_ENV=test, which short-circuits the first operand of the
    // isTest check, so Boolean(env.VITEST) is never evaluated there.
    // Clearing NODE_ENV forces evaluation of that second operand, and the
    // resulting isTest=true must reach the sink as nonBlocking: false.
    vi.resetModules();
    const getConsoleSink = vi.fn(() => ({}));
    vi.doMock("@logtape/logtape", () => {
      const sink = {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };
      return { ...logTapeMock(sink), getConsoleSink };
    });
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VITEST", "true");

    const { configureLoggingSync: freshConfigure } = await import(
      "@/lib/logger"
    );
    freshConfigure();

    // nonBlocking: !isTest — isTest true means the sink must be blocking.
    expect(getConsoleSink).toHaveBeenCalledWith(
      expect.objectContaining({ nonBlocking: false }),
    );

    vi.unstubAllEnvs();
    vi.doUnmock("@logtape/logtape");
    vi.resetModules();
  });

  it("lazily initializes when getLogger is called first", async () => {
    vi.resetModules();
    const { getLogger: freshGetLogger } = await import("@/lib/logger");
    const log = freshGetLogger(["app", "lazy"]);
    expect(log).toBeDefined();
    vi.resetModules();
  });

  it("routes AI_SDK_LOG_WARNINGS to LogTape debug and warn sinks", async () => {
    vi.resetModules();
    const debugMock = vi.fn();
    const warnMock = vi.fn();
    vi.doMock("@logtape/logtape", async (importOriginal) => {
      const actual = await importOriginal<typeof import("@logtape/logtape")>();
      return {
        ...actual,
        getLogger: vi.fn((category) => {
          if (Array.isArray(category) && category.join(".").includes("ai.warnings")) {
            return { debug: debugMock, warn: warnMock };
          }
          return actual.getLogger(category);
        }),
      };
    });

    const { configureLoggingSync: freshConfig } = await import("@/lib/logger");
    freshConfig();

    expect(typeof (globalThis as any).AI_SDK_LOG_WARNINGS).toBe("function");

    // 1. Compatibility warning
    (globalThis as any).AI_SDK_LOG_WARNINGS({
      warnings: [
        {
          type: "compatibility",
          feature: "JSON Schema propertyNames",
          details: "Removed propertyNames",
        },
        {
          type: "compatibility",
        },
      ],
      provider: "openai.chat",
      model: "test-model",
    });

    expect(debugMock).toHaveBeenCalledTimes(2);
    expect(debugMock).toHaveBeenNthCalledWith(
      1,
      "AI SDK compatibility warning ({provider}/{model}): {feature} - {details}",
      {
        provider: "openai.chat",
        model: "test-model",
        feature: "JSON Schema propertyNames",
        details: "Removed propertyNames",
      },
    );
    expect(debugMock).toHaveBeenNthCalledWith(
      2,
      "AI SDK compatibility warning ({provider}/{model}): {feature} - {details}",
      {
        provider: "openai.chat",
        model: "test-model",
        feature: "unknown",
        details: "",
      },
    );

    // 2. Non-compatibility warning with fallback properties
    (globalThis as any).AI_SDK_LOG_WARNINGS({
      warnings: [
        {
          type: "unsupported",
          message: "Feature X unsupported",
        },
        {
          type: "deprecated",
          feature: "old-param",
        },
        {
          type: "deprecated",
          feature: "old-param",
          details: "use new-param",
        },
        "raw-string-warning" as any,
      ],
    });

    expect(warnMock).toHaveBeenCalledTimes(4);

    vi.doUnmock("@logtape/logtape");
    vi.resetModules();
  });

  it("omits the otel sink when OTEL_EXPORTER_OTLP_ENDPOINT is unset outside test mode", async () => {
    vi.resetModules();
    const configureSync = vi.fn();
    const getOpenTelemetrySink = vi.fn(() => vi.fn());
    vi.doMock("@/config/env", () => ({
      env: {
        LOG_LEVEL: "info",
        NODE_ENV: "production",
        VITEST: undefined,
        OTEL_EXPORTER_OTLP_ENDPOINT: undefined,
      },
    }));
    vi.doMock("@logtape/logtape", () => ({
      ...logTapeMock({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
      configureSync,
    }));
    vi.doMock("@logtape/otel", () => ({ getOpenTelemetrySink }));

    const { configureLoggingSync: freshConfigure } = await import("@/lib/logger");
    freshConfigure();

    expect(getOpenTelemetrySink).not.toHaveBeenCalled();
    const config = configureSync.mock.calls[0][0];
    expect(config.sinks.otel).toBeUndefined();
    const appLogger = config.loggers.find(
      (l: { category: string[] }) => l.category.join() === "app",
    );
    expect(appLogger.sinks).toEqual(["console"]);

    vi.doUnmock("@logtape/otel");
    vi.doUnmock("@logtape/logtape");
    vi.doUnmock("@/config/env");
    vi.resetModules();
  });

  it("attaches the otel sink when OTEL_EXPORTER_OTLP_ENDPOINT is set outside test mode", async () => {
    vi.resetModules();
    const configureSync = vi.fn();
    const otelSink = vi.fn();
    const getOpenTelemetrySink = vi.fn(() => otelSink);
    vi.doMock("@/config/env", () => ({
      env: {
        LOG_LEVEL: "info",
        NODE_ENV: "production",
        VITEST: undefined,
        OTEL_SERVICE_NAME: "ai-client",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318",
      },
    }));
    vi.doMock("@logtape/logtape", () => ({
      ...logTapeMock({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
      configureSync,
    }));
    vi.doMock("@logtape/otel", () => ({ getOpenTelemetrySink }));

    const { configureLoggingSync: freshConfigure } = await import("@/lib/logger");
    freshConfigure();

    expect(getOpenTelemetrySink).toHaveBeenCalledWith({
      serviceName: "ai-client",
      exceptionAttributes: "semconv",
    });
    const config = configureSync.mock.calls[0][0];
    expect(config.sinks.otel).toBe(otelSink);
    const appLogger = config.loggers.find(
      (l: { category: string[] }) => l.category.join() === "app",
    );
    expect(appLogger.sinks).toEqual(["console", "otel"]);

    vi.doUnmock("@logtape/otel");
    vi.doUnmock("@logtape/logtape");
    vi.doUnmock("@/config/env");
    vi.resetModules();
  });
});

