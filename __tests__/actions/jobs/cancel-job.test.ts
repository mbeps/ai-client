import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock auth session
const mockRequireSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

// Mock Inngest run service
const mockCancelInngestRun = vi.hoisted(() => vi.fn());
vi.mock("@/lib/inngest/run-service/cancel-inngest-run", () => ({
  cancelInngestRun: mockCancelInngestRun,
}));

// Mock chat abort registry & execution abort registry
const mockChatAbortRegistry = vi.hoisted(() => ({
  abort: vi.fn().mockReturnValue(true),
  getInitiatorUserId: vi.fn<() => string | undefined>(() => undefined),
}));
const mockExecutionAbortRegistry = vi.hoisted(() => ({
  abort: vi.fn().mockReturnValue(true),
}));
vi.mock("@/lib/chat/chat-abort-registry", () => ({
  chatAbortRegistry: mockChatAbortRegistry,
}));
vi.mock("@/lib/inngest/execution-abort-registry", () => ({
  executionAbortRegistry: mockExecutionAbortRegistry,
}));

// Mock Inngest client
const mockInngest = vi.hoisted(() => ({
  send: vi.fn().mockResolvedValue({ ids: ["evt-1"] }),
  realtime: {
    publish: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("@/lib/inngest/client", () => ({
  inngest: mockInngest,
}));

// Mock Drizzle database
const mockUpdateReturning = vi.hoisted(() =>
  vi.fn().mockResolvedValue([{ id: "run-wf-999" }]),
);
const mockUpdateWhere = vi.hoisted(() =>
  vi.fn().mockReturnValue({ returning: mockUpdateReturning }),
);
const mockUpdateSet = vi.hoisted(() => vi.fn().mockReturnValue({ where: mockUpdateWhere }));
const mockUpdate = vi.hoisted(() => vi.fn().mockReturnValue({ set: mockUpdateSet }));

const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    value: { role: "owner", ownerId: "user-123" },
  }),
);

vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    update: mockUpdate,
  },
}));

import { cancelJob } from "@/actions/jobs/cancel-job";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";

describe("cancelJob Server Action", () => {
  const mockUser = { id: "user-123", email: "test@example.com" };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-123" },
    });
    mockChatAbortRegistry.getInitiatorUserId.mockReturnValue(undefined);
    mockRequireSession.mockResolvedValue({
      user: mockUser,
      session: { id: "session-abc" },
    });
    mockCancelInngestRun.mockResolvedValue({ success: true });
  });

  describe("Authentication and Input Validation", () => {
    it("throws unauthorized error when session is missing", async () => {
      const { AppException } = await import("@/lib/error/app-exception");
      const { ERROR_CODE } = await import("@/lib/error/error-code");
      mockRequireSession.mockRejectedValueOnce(
        new AppException({
          code: ERROR_CODE.UNAUTHORIZED,
          message: "Unauthorized",
        }),
      );

      const res = await cancelJob("run-123");
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "UNAUTHORIZED",
          message: "Unauthorized",
        }),
      });
    });

    it("rejects when runId is empty or not provided", async () => {
      const res = await cancelJob("");
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "INVALID_INPUT",
        }),
      });
    });
  });

  describe("Inngest Cancellation", () => {
    it("calls cancelInngestRun with runId and user ID, returning success", async () => {
      const result = await cancelJob("run-123");

      expect(mockCancelInngestRun).toHaveBeenCalledWith("run-123", mockUser.id);
      expect(result).toEqual({ ok: true, value: { success: true } });
      expect(mockChatAbortRegistry.abort).not.toHaveBeenCalled();
      expect(mockInngest.send).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("returns failure when cancelInngestRun returns failure", async () => {
      mockCancelInngestRun.mockResolvedValueOnce({
        success: false,
        error: "Run not found or already completed",
      });

      const result = await cancelJob("run-123");

      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "UPSTREAM_HTTP",
          message: "Run not found or already completed",
        }),
      });

      // Also test fallback message when cancelResult.error is empty/undefined
      mockCancelInngestRun.mockResolvedValueOnce({
        success: false,
      } as any);

      const resultFallback = await cancelJob("run-123");
      expect(resultFallback).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "UPSTREAM_HTTP",
          message: "Failed to cancel run",
        }),
      });
    });
  });

  describe("Dual-Layer Abort for Chat", () => {
    it("returns an upstream failure when neither cancellation path succeeds", async () => {
      mockChatAbortRegistry.abort.mockReturnValueOnce(false);
      mockInngest.send.mockRejectedValueOnce(new Error("Inngest unavailable"));

      const result = await cancelJob("run-123", { chatId: "chat-xyz" });

      expect(result).toMatchObject({
        ok: false,
        error: { code: "UPSTREAM_HTTP" },
      });
      expect(mockCancelInngestRun).not.toHaveBeenCalled();
    });

    it("aborts in-memory controller, dispatches realtime/cancel events, and does not invoke cancelInngestRun to preserve COMPLETED status", async () => {
      const result = await cancelJob("run-123", { chatId: "chat-xyz" });

      expect(mockCancelInngestRun).not.toHaveBeenCalled();
      expect(mockChatAbortRegistry.abort).toHaveBeenCalledWith("chat-xyz");
      expect(mockInngest.send).toHaveBeenCalledWith({
        name: "chat/response.cancel",
        data: {
          chatId: "chat-xyz",
          userId: mockUser.id,
        },
      });
      expect(result).toEqual({ ok: true, value: { success: true } });
    });

    it("returns FORBIDDEN when a user-role collaborator tries to cancel another user's run", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "user", ownerId: "owner-1" },
      });
      mockChatAbortRegistry.getInitiatorUserId.mockReturnValueOnce("other-user");

      const result = await cancelJob("run-123", { chatId: "shared-chat" });
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "FORBIDDEN" }),
      });
      expect(mockChatAbortRegistry.abort).not.toHaveBeenCalled();
    });

    it("returns NOT_FOUND and does not abort when chatId is not owned by user", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });
      const result = await cancelJob("run-123", { chatId: "foreign-chat" });

      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND" }),
      });
      expect(mockChatAbortRegistry.abort).not.toHaveBeenCalled();
      expect(mockInngest.send).not.toHaveBeenCalled();
    });
  });

  describe("Dual-Layer Abort for DAG Workflows", () => {
    it("updates workflowRun status in DB to failed and emits workflows/run.cancel", async () => {
      mockUpdateReturning.mockResolvedValueOnce([{ id: "run-wf-999" }]);
      const result = await cancelJob("run-123", {
        workflowRunId: "run-wf-999",
      });

      expect(mockCancelInngestRun).toHaveBeenCalledWith("run-123", mockUser.id);
      expect(mockUpdate).toHaveBeenCalledWith(workflowRun);
      expect(mockUpdateSet).toHaveBeenCalledWith({
        status: "failed",
        errorMessage: "Cancelled by user",
      });
      expect(mockUpdateWhere).toHaveBeenCalled();
      expect(mockUpdateReturning).toHaveBeenCalled();
      expect(mockExecutionAbortRegistry.abort).toHaveBeenCalledWith(
        "workflow:run-wf-999",
      );
      expect(mockInngest.send).toHaveBeenCalledWith({
        name: "workflows/run.cancel",
        data: { runId: "run-wf-999" },
      });
      expect(result).toEqual({ ok: true, value: { success: true } });
    });

    it("skips cancelInngestRun for synthetic workflow-run:<id> job IDs after DB fail and cancel event", async () => {
      mockUpdateReturning.mockResolvedValueOnce([{ id: "run-wf-synth" }]);
      const result = await cancelJob("workflow-run:run-wf-synth", {
        workflowRunId: "run-wf-synth",
      });

      expect(mockUpdate).toHaveBeenCalledWith(workflowRun);
      expect(mockUpdateSet).toHaveBeenCalledWith({
        status: "failed",
        errorMessage: "Cancelled by user",
      });
      expect(mockExecutionAbortRegistry.abort).toHaveBeenCalledWith(
        "workflow:run-wf-synth",
      );
      expect(mockInngest.send).toHaveBeenCalledWith({
        name: "workflows/run.cancel",
        data: { runId: "run-wf-synth" },
      });
      expect(mockCancelInngestRun).not.toHaveBeenCalled();
      expect(result).toEqual({ ok: true, value: { success: true } });
    });

    it("returns NOT_FOUND and skips workflows/run.cancel when workflowRun does not belong to user or is missing", async () => {
      mockUpdateReturning.mockResolvedValueOnce([]);
      const result = await cancelJob("run-123", {
        workflowRunId: "run-wf-foreign",
      });

      expect(mockInngest.send).not.toHaveBeenCalled();
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "NOT_FOUND",
        }),
      });
    });
  });

  describe("Dual-Layer Abort with Both Chat and Workflow Options", () => {
    it("executes both abort pathways if both options are provided", async () => {
      const result = await cancelJob("run-123", {
        chatId: "chat-xyz",
        workflowRunId: "run-wf-999",
      });

      expect(mockChatAbortRegistry.abort).toHaveBeenCalledWith("chat-xyz");
      expect(mockInngest.send).toHaveBeenCalledWith({
        name: "chat/response.cancel",
        data: {
          chatId: "chat-xyz",
          userId: mockUser.id,
        },
      });
      expect(mockUpdate).toHaveBeenCalledWith(workflowRun);
      expect(result).toEqual({ ok: true, value: { success: true } });
    });

    it("returns FORBIDDEN when a user-role collaborator tries to cancel another user's run", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "user", ownerId: "owner-1" },
      });
      mockChatAbortRegistry.getInitiatorUserId.mockReturnValueOnce("other-user");

      const result = await cancelJob("run-123", { chatId: "shared-chat" });
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "FORBIDDEN" }),
      });
      expect(mockChatAbortRegistry.abort).not.toHaveBeenCalled();
    });

    it("returns NOT_FOUND and does not abort when chatId is not owned by user", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });
      const result = await cancelJob("run-123", { chatId: "foreign-chat" });

      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND" }),
      });
      expect(mockChatAbortRegistry.abort).not.toHaveBeenCalled();
      expect(mockInngest.send).not.toHaveBeenCalled();
    });
  });

  describe("Dual-Layer Abort for Translations", () => {
    it("updates workflowTranslation status in DB to failed, emits workflows/translate.cancel, and calls cancelInngestRun", async () => {
      mockUpdateReturning.mockResolvedValueOnce([{ id: "trans-999" }]);
      const result = await cancelJob("run-trans-123", {
        translationId: "trans-999",
      });

      expect(mockUpdate).toHaveBeenCalled();
      expect(mockUpdateSet).toHaveBeenCalledWith({
        status: "failed",
        errorMessage: "Cancelled by user",
      });
      expect(mockExecutionAbortRegistry.abort).toHaveBeenCalledWith(
        "translation:trans-999",
      );
      expect(mockInngest.send).toHaveBeenCalledWith({
        name: "workflows/translate.cancel",
        data: { translationId: "trans-999" },
      });
      expect(mockCancelInngestRun).toHaveBeenCalledWith(
        "run-trans-123",
        mockUser.id,
      );
      expect(result).toEqual({ ok: true, value: { success: true } });
    });

    it("returns NOT_FOUND and skips workflows/translate.cancel and cancelInngestRun when translationId is not owned or already finished", async () => {
      mockUpdateReturning.mockResolvedValueOnce([]);
      const result = await cancelJob("run-trans-123", {
        translationId: "trans-missing",
      });

      expect(mockInngest.send).not.toHaveBeenCalled();
      expect(mockCancelInngestRun).not.toHaveBeenCalled();
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND" }),
      });
    });
  });
});
