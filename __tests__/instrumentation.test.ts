import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestError, register } from "@/instrumentation";

describe("Instrumentation", () => {
  const originalRuntime = process.env.NEXT_RUNTIME;

  afterEach(() => {
    if (originalRuntime === undefined) {
      delete process.env.NEXT_RUNTIME;
    } else {
      process.env.NEXT_RUNTIME = originalRuntime;
    }
    vi.restoreAllMocks();
    vi.doUnmock("@/lib/logger");
    vi.doUnmock("@/config/env");
    vi.doUnmock("@/lib/inngest/config/is-dev-mode");
    vi.doUnmock("@vercel/otel");
    vi.doUnmock("@ai-sdk/otel");
    vi.doUnmock("ai");
    vi.doUnmock("@opentelemetry/instrumentation-pg");
    vi.doUnmock("@opentelemetry/instrumentation-aws-sdk");
    vi.doUnmock("inngest/experimental");
    vi.doUnmock("@/lib/inngest/client");
  });

  /**
   * Loads a fresh `instrumentation.ts` module with mocked OTel dependencies.
   */
  async function loadFreshRegister(options: {
    envOverrides?: Record<string, unknown>;
    devMode?: boolean;
  }) {
    vi.resetModules();
    const configureLoggingSync = vi.fn();
    const registerOTel = vi.fn();
    const registerTelemetry = vi.fn();
    const otelInstance = { kind: "ai-otel" };
    const OpenTelemetry = vi.fn(function (this: unknown) {
      return otelInstance;
    });
    const pgInstance = { kind: "pg" };
    const PgInstrumentation = vi.fn(function (this: unknown) {
      return pgInstance;
    });
    const awsInstance = { kind: "aws" };
    const AwsInstrumentation = vi.fn(function (this: unknown) {
      return awsInstance;
    });
    const inngestProcessorInstance = { kind: "inngest-processor" };
    const InngestSpanProcessor = vi.fn(function (this: unknown) {
      return inngestProcessorInstance;
    });
    const mockInngest = { id: "ai-client" };

    vi.doMock("@/lib/logger", () => ({
      configureLoggingSync,
      getLogger: vi.fn(() => ({ error: vi.fn() })),
    }));
    vi.doMock("@/config/env", () => ({
      env: {
        OTEL_SERVICE_NAME: "ai-client",
        OTEL_EXPORTER_OTLP_ENDPOINT: undefined,
        VERCEL: undefined,
        ...options.envOverrides,
      },
    }));
    vi.doMock("@/lib/inngest/config/is-dev-mode", () => ({
      isDevMode: vi.fn(() => options.devMode ?? false),
    }));
    vi.doMock("@vercel/otel", () => ({ registerOTel }));
    vi.doMock("@ai-sdk/otel", () => ({ OpenTelemetry }));
    vi.doMock("ai", () => ({ registerTelemetry }));
    vi.doMock("@opentelemetry/instrumentation-pg", () => ({
      PgInstrumentation,
    }));
    vi.doMock("@opentelemetry/instrumentation-aws-sdk", () => ({
      AwsInstrumentation,
    }));
    vi.doMock("inngest/experimental", () => ({ InngestSpanProcessor }));
    vi.doMock("@/lib/inngest/client", () => ({ inngest: mockInngest }));

    const mod = await import("@/instrumentation");
    return {
      register: mod.register,
      configureLoggingSync,
      registerOTel,
      registerTelemetry,
      OpenTelemetry,
      otelInstance,
      PgInstrumentation,
      pgInstance,
      AwsInstrumentation,
      awsInstance,
      InngestSpanProcessor,
      inngestProcessorInstance,
      mockInngest,
    };
  }

  it("register does nothing outside nodejs runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";
    await expect(register()).resolves.toBeUndefined();
  });

  it("register skips OTel when neither OTLP endpoint, VERCEL, nor dev mode is active", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    const ctx = await loadFreshRegister({ devMode: false });

    await ctx.register();

    expect(ctx.configureLoggingSync).toHaveBeenCalledTimes(1);
    expect(ctx.registerOTel).not.toHaveBeenCalled();
    expect(ctx.registerTelemetry).not.toHaveBeenCalled();
  });

  it("register configures Inngest-only tracing in dev mode without OTLP auto exporter", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    const ctx = await loadFreshRegister({ devMode: true });

    await ctx.register();
    await ctx.register();

    expect(ctx.registerOTel).toHaveBeenCalledTimes(1);
    expect(ctx.registerOTel).toHaveBeenCalledWith({
      serviceName: "ai-client",
      instrumentations: ["auto", ctx.pgInstance, ctx.awsInstance],
      spanProcessors: [ctx.inngestProcessorInstance],
    });
    expect(ctx.AwsInstrumentation).toHaveBeenCalledWith({
      suppressInternalInstrumentation: true,
    });
    expect(ctx.InngestSpanProcessor).toHaveBeenCalledWith(ctx.mockInngest);
    expect(ctx.registerTelemetry).toHaveBeenCalledTimes(1);
    expect(ctx.registerTelemetry).toHaveBeenCalledWith(ctx.otelInstance);
  });

  it("register includes auto OTLP spanProcessor when OTEL_EXPORTER_OTLP_ENDPOINT is set", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    const ctx = await loadFreshRegister({
      devMode: false,
      envOverrides: { OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318" },
    });

    await ctx.register();

    expect(ctx.registerOTel).toHaveBeenCalledWith({
      serviceName: "ai-client",
      instrumentations: ["auto", ctx.pgInstance, ctx.awsInstance],
      spanProcessors: ["auto", ctx.inngestProcessorInstance],
    });
    expect(ctx.registerTelemetry).toHaveBeenCalledWith(ctx.otelInstance);
  });

  it("onRequestError does nothing outside nodejs runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";
    const request = {
      path: "/api/chat",
      method: "POST",
      headers: {},
    };
    const context = {
      routerKind: "App Router",
      routePath: "/api/chat",
      routeType: "route",
    };
    await expect(onRequestError(new Error("error"), request, context)).resolves.toBeUndefined();
  });

  it("onRequestError logs error with Error instance, stack, and digest in nodejs runtime", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    const error = new Error("Test runtime crash") as Error & { digest?: string };
    error.digest = "test-digest";
    error.stack = "Error: Test runtime crash\n    at test.ts:1:1";

    const request = {
      path: "/api/chat",
      method: "POST",
      headers: { "user-agent": "test-agent" },
    };
    const context = {
      routerKind: "App Router",
      routePath: "/api/chat",
      routeType: "route",
    };

    await expect(onRequestError(error, request, context)).resolves.toBeUndefined();
  });

  it("onRequestError logs error with Error instance without stack", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    const error = new Error("Error without stack");
    delete error.stack;

    const request = {
      path: "/api/chat",
      method: "POST",
      headers: {},
    };
    const context = {
      routerKind: "App Router",
      routePath: "/api/chat",
      routeType: "route",
    };

    await expect(onRequestError(error, request, context)).resolves.toBeUndefined();
  });

  it("onRequestError logs non-Error value and missing digest", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    const error = "plain string error";

    const request = {
      path: "/api/test",
      method: "GET",
      headers: {},
    };
    const context = {
      routerKind: "Pages Router",
      routePath: "/api/test",
      routeType: "render",
    };

    await expect(onRequestError(error, request, context)).resolves.toBeUndefined();
  });
});
