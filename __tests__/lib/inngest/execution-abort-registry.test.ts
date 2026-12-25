import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import { executionAbortRegistry } from "@/lib/inngest/execution-abort-registry";

const mockLog = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));

const KEYS = ["workflow:run-1", "translation:t-1", "chat:c-1"];

describe("executionAbortRegistry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of KEYS) executionAbortRegistry.delete(key);
  });

  afterEach(() => {
    for (const key of KEYS) executionAbortRegistry.delete(key);
  });

  it("registers, tracks initiatorUserId, aborts, and conditionally releases keyed executions", () => {
    const first = executionAbortRegistry.register("workflow:run-1", "user-1");
    expect(executionAbortRegistry.has("workflow:run-1")).toBe(true);
    expect(executionAbortRegistry.getInitiatorUserId("workflow:run-1")).toBe(
      "user-1",
    );

    const second = executionAbortRegistry.register("workflow:run-1", "user-2");
    expect(first.controller.signal.aborted).toBe(true);
    expect(second.controller.signal.aborted).toBe(false);

    // Releasing stale controller must not remove active controller
    first.release();
    expect(executionAbortRegistry.has("workflow:run-1")).toBe(true);

    // Aborting stops active controller and removes entry
    expect(executionAbortRegistry.abort("workflow:run-1")).toBe(true);
    expect(second.controller.signal.aborted).toBe(true);
    expect(executionAbortRegistry.abort("workflow:run-1")).toBe(false);

    // Active release removes entry cleanly
    const tHandle = executionAbortRegistry.register("translation:t-1");
    tHandle.release();
    expect(executionAbortRegistry.has("translation:t-1")).toBe(false);
  });

  it("exposes centralized timeout profiles safely below Inngest maxDuration=300s", () => {
    expect(EXECUTION_TIMEOUTS.LLM_STREAM.stepMs).toBeLessThan(300_000);
    expect(EXECUTION_TIMEOUTS.LLM_CLASSIFIER.stepMs).toBeLessThan(
      EXECUTION_TIMEOUTS.LLM_STREAM.stepMs,
    );
    expect(EXECUTION_TIMEOUTS.SUBAGENT_APPROVAL_MS).toBeLessThan(300_000);
  });
});
