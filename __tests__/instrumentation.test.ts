import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRequestError, register } from "@/instrumentation";

const { logError, getLogger, configureLoggingSync } = vi.hoisted(() => ({
  logError: vi.fn(),
  getLogger: vi.fn(),
  configureLoggingSync: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  configureLoggingSync,
  getLogger,
}));

describe("Instrumentation", () => {
  const originalRuntime = process.env.NEXT_RUNTIME;

  beforeEach(() => {
    getLogger.mockReturnValue({ error: logError });
  });

  afterEach(() => {
    process.env.NEXT_RUNTIME = originalRuntime;
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("register does nothing outside nodejs runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";
    await expect(register()).resolves.toBeUndefined();
  });

  it("register configures logging when in nodejs runtime", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    await expect(register()).resolves.toBeUndefined();
    expect(configureLoggingSync).toHaveBeenCalledOnce();
  });

  it("logs request metadata and the error stack in nodejs runtime", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    getLogger.mockReturnValue({ error: logError });
    const error = Object.assign(new Error("crash"), { digest: "digest-1" });
    const request = { path: "/api/chat", method: "POST", headers: {} };
    const context = { routerKind: "App Router", routePath: "/api/chat", routeType: "route" };

    await onRequestError(error, request, context);

    expect(getLogger).toHaveBeenCalledWith(["app", "instrumentation"]);
    expect(logError).toHaveBeenCalledWith(expect.any(String), {
      digest: "digest-1",
      path: "/api/chat",
      method: "POST",
      routeType: "route",
      routePath: "/api/chat",
      error: error.stack,
    });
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
