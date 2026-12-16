import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const mockRequireSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockSelectOrderBy = vi.hoisted(() => vi.fn());
const mockSelectLimit = vi.hoisted(() => vi.fn());
const mockInsertReturning = vi.hoisted(() => vi.fn());
const mockInsertValues = vi.hoisted(() =>
  vi.fn(() => ({ returning: mockInsertReturning })),
);

const mockExecute = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const mockTransaction = vi.hoisted(() => vi.fn());

vi.mock("@/drizzle/db", () => {
  const mockDb = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: mockSelectWhere,
      })),
    })),
    insert: vi.fn(() => ({
      values: mockInsertValues,
    })),
    execute: mockExecute,
    transaction: mockTransaction,
  };
  mockTransaction.mockImplementation(
    async (fn: (tx: typeof mockDb) => Promise<unknown>) => fn(mockDb),
  );
  return {
    db: mockDb,
  };
});

import {
  createWorkflowChat,
  getOrCreateWorkflowChat,
  listWorkflowChats,
} from "@/actions/workflows/get-or-create-workflow-chat";

const WF_ID = "11111111-1111-4111-8111-111111111111";
const WF_FOREIGN = "22222222-2222-4222-8222-222222222222";

describe("workflow chat actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  describe("getOrCreateWorkflowChat", () => {
    it("returns INVALID_INPUT for non-UUID workflowId", async () => {
      const result = await getOrCreateWorkflowChat("not-a-uuid");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
      expect(mockSelectWhere).not.toHaveBeenCalled();
    });

    it("returns NOT_FOUND when workflow is missing or owned by another user", async () => {
      mockSelectWhere.mockResolvedValueOnce([]);

      const result = await getOrCreateWorkflowChat(WF_FOREIGN);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe(ERROR_CODE.NOT_FOUND);
      }
      expect(mockInsertValues).not.toHaveBeenCalled();
    });

    it("returns existing builder chat when one already exists (idempotent)", async () => {
      const existingChat = {
        id: "chat-existing",
        title: "Builder: My Flow",
        userId: "user-1",
        workflowId: WF_ID,
      };
      mockSelectWhere
        .mockResolvedValueOnce([{ id: WF_ID, name: "My Flow" }])
        .mockReturnValueOnce({ orderBy: mockSelectOrderBy });
      mockSelectOrderBy.mockReturnValueOnce({ limit: mockSelectLimit });
      mockSelectLimit.mockResolvedValueOnce([existingChat]);

      const result = await getOrCreateWorkflowChat(WF_ID);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(existingChat);
      }
      expect(mockInsertValues).not.toHaveBeenCalled();
    });

    it("creates a new builder chat with workflowId when none exists", async () => {
      const createdChat = {
        id: "chat-new",
        title: "Builder: My Flow",
        userId: "user-1",
        workflowId: WF_ID,
      };
      mockSelectWhere
        .mockResolvedValueOnce([{ id: WF_ID, name: "My Flow" }])
        .mockReturnValueOnce({ orderBy: mockSelectOrderBy });
      mockSelectOrderBy.mockReturnValueOnce({ limit: mockSelectLimit });
      mockSelectLimit.mockResolvedValueOnce([]);
      mockInsertReturning.mockResolvedValueOnce([createdChat]);

      const result = await getOrCreateWorkflowChat(WF_ID);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(createdChat);
      }
      expect(mockTransaction).toHaveBeenCalledOnce();
      expect(mockExecute).toHaveBeenCalledOnce();
      expect(mockInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "user-1",
          workflowId: WF_ID,
          title: "Builder: My Flow",
        }),
      );
    });
  });

  describe("createWorkflowChat", () => {
    it("returns INVALID_INPUT for non-UUID workflowId", async () => {
      const result = await createWorkflowChat("not-a-uuid");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    });

    it("returns NOT_FOUND when workflow is not owned by user", async () => {
      mockSelectWhere.mockResolvedValueOnce([]);

      const result = await createWorkflowChat(WF_FOREIGN);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe(ERROR_CODE.NOT_FOUND);
      }
      expect(mockInsertValues).not.toHaveBeenCalled();
    });

    it("creates a fresh builder chat without deleting existing history", async () => {
      const freshChat = {
        id: "chat-fresh",
        title: "Builder: My Flow",
        userId: "user-1",
        workflowId: WF_ID,
      };
      mockSelectWhere.mockResolvedValueOnce([{ id: WF_ID, name: "My Flow" }]);
      mockInsertReturning.mockResolvedValueOnce([freshChat]);

      const result = await createWorkflowChat(WF_ID);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(freshChat);
      }
      expect(mockInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "user-1",
          workflowId: WF_ID,
          title: "Builder: My Flow",
        }),
      );
    });
  });

  describe("listWorkflowChats", () => {
    it("returns INVALID_INPUT for non-UUID workflowId", async () => {
      const result = await listWorkflowChats("not-a-uuid");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    });

    it("returns NOT_FOUND when workflow is not owned by user", async () => {
      mockSelectWhere.mockResolvedValueOnce([]);

      const result = await listWorkflowChats(WF_FOREIGN);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe(ERROR_CODE.NOT_FOUND);
      }
    });

    it("returns all builder chats for the workflow ordered by updatedAt with limit 100", async () => {
      const rows = [
        { id: "chat-2", title: "Second", workflowId: WF_ID },
        { id: "chat-1", title: "First", workflowId: WF_ID },
      ];
      mockSelectWhere
        .mockResolvedValueOnce([{ id: WF_ID, name: "My Flow" }])
        .mockReturnValueOnce({ orderBy: mockSelectOrderBy });
      mockSelectOrderBy.mockReturnValueOnce({ limit: mockSelectLimit });
      mockSelectLimit.mockResolvedValueOnce(rows);

      const result = await listWorkflowChats(WF_ID);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(rows);
      }
      expect(mockSelectLimit).toHaveBeenCalledWith(100);
    });
  });
});
