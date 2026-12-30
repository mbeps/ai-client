import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEntityOptions } from "@/hooks/use-entity-options";

// ─── Hoisted mock variables (must run before vi.mock factories) ────────────
const mockPush = vi.hoisted(() => vi.fn());
const mockReplace = vi.hoisted(() => vi.fn());
const mockRefresh = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());

// ─── Mocks ─────────────────────────────────────────────────────────────────
vi.mock("next/navigation", () => ({
  useRouter: vi.fn().mockReturnValue({
    push: mockPush,
    replace: mockReplace,
    refresh: mockRefresh,
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
  },
}));

// Mock useIsMobile
vi.mock("@/hooks/use-is-mobile", () => ({
  useIsMobile: vi.fn().mockReturnValue(false),
}));

// ─── Tests ─────────────────────────────────────────────────────────────────
describe("useEntityOptions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── Initial state ────────────────────────────────────────────────────────
  describe("initial state", () => {
    it("returns showRename=false, showDelete=false, isDeleting=false", () => {
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project" }),
      );
      expect(result.current.showRename).toBe(false);
      expect(result.current.showDelete).toBe(false);
      expect(result.current.isDeleting).toBe(false);
    });

    it("exposes isMobile from the hook", () => {
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project" }),
      );
      expect(result.current.isMobile).toBe(false);
    });
  });

  // ── dialog state setters ─────────────────────────────────────────────────
  describe("dialog state", () => {
    it("setShowRename toggles showRename", () => {
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project" }),
      );
      act(() => result.current.setShowRename(true));
      expect(result.current.showRename).toBe(true);
      act(() => result.current.setShowRename(false));
      expect(result.current.showRename).toBe(false);
    });

    it("setShowDelete toggles showDelete", () => {
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project" }),
      );
      act(() => result.current.setShowDelete(true));
      expect(result.current.showDelete).toBe(true);
    });
  });

  // ── handleRename ─────────────────────────────────────────────────────────
  describe("handleRename", () => {
    it("calls onRename with the entity id and new name", async () => {
      const onRename = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project", onRename }),
      );

      await act(async () => {
        await result.current.handleRename("New Name");
      });

      expect(onRename).toHaveBeenCalledWith("ent-1", "New Name");
    });

    it("shows a success toast on success", async () => {
      const onRename = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project", onRename }),
      );

      await act(async () => {
        await result.current.handleRename("New Name");
      });

      expect(mockToastSuccess).toHaveBeenCalledWith("Project renamed");
    });

    it("returns false on Result failure and true on success", async () => {
      const onRename = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, error: { message: "Denied" } })
        .mockResolvedValueOnce({ ok: true, value: {} });
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project", onRename }),
      );

      let firstOk: boolean | undefined;
      let secondOk: boolean | undefined;
      await act(async () => {
        firstOk = await result.current.handleRename("Fail Name");
        secondOk = await result.current.handleRename("Good Name");
      });

      expect(firstOk).toBe(false);
      expect(secondOk).toBe(true);
    });

    it("shows an error toast and re-throws on failure", async () => {
      const onRename = vi.fn().mockRejectedValue(new Error("rename failed"));
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project", onRename }),
      );

      await expect(
        act(async () => {
          await result.current.handleRename("Bad Name");
        }),
      ).rejects.toThrow("rename failed");

      expect(mockToastError).toHaveBeenCalledWith("Failed to rename project");
    });

    it("does nothing when onRename is not provided", async () => {
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project" }),
      );

      await act(async () => {
        await result.current.handleRename("Whatever");
      });

      expect(mockToastSuccess).not.toHaveBeenCalled();
    });
  });

  // ── handleDelete ─────────────────────────────────────────────────────────
  describe("handleDelete", () => {
    it("calls onDelete with the entity id", async () => {
      const onDelete = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Assistant", onDelete }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(onDelete).toHaveBeenCalledWith("ent-1");
    });

    it("shows a success toast on success", async () => {
      const onDelete = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Assistant", onDelete }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockToastSuccess).toHaveBeenCalledWith("Assistant deleted");
    });

    it("replaces route with redirectPath after successful deletion", async () => {
      const onDelete = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useEntityOptions({
          id: "ent-1",
          type: "Assistant",
          onDelete,
          redirectPath: "/assistants",
        }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockReplace).toHaveBeenCalledWith("/assistants");
      expect(mockPush).not.toHaveBeenCalled();
    });

    it("does not navigate when redirectPath is not provided", async () => {
      const onDelete = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Assistant", onDelete }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockPush).not.toHaveBeenCalled();
    });

    it("shows error toast and resets isDeleting on failure", async () => {
      const onDelete = vi.fn().mockRejectedValue(new Error("delete failed"));
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Assistant", onDelete }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockToastError).toHaveBeenCalledWith("Failed to delete assistant");
      expect(result.current.isDeleting).toBe(false);
    });

    it("sets isDeleting=true during deletion and false after", async () => {
      let resolveDelete!: () => void;
      const onDelete = vi.fn().mockReturnValue(
        new Promise<void>((res) => {
          resolveDelete = res;
        }),
      );
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project", onDelete }),
      );

      // Start deleting but don't await — check isDeleting immediately
      act(() => {
        result.current.handleDelete();
      });
      expect(result.current.isDeleting).toBe(true);

      // Resolve the promise and check it resets
      await act(async () => {
        resolveDelete();
      });
      expect(result.current.isDeleting).toBe(false);
    });

    it("does nothing when onDelete is not provided", async () => {
      const { result } = renderHook(() =>
        useEntityOptions({ id: "ent-1", type: "Project" }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    it("refreshes router on delete when useRouterRefresh is true", async () => {
      const onDelete = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useEntityOptions({
          id: "ent-1",
          type: "Project",
          onDelete,
          useRouterRefresh: true,
        }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  describe("useRouterRefresh on rename", () => {
    it("refreshes router on rename when useRouterRefresh is true", async () => {
      const onRename = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useEntityOptions({
          id: "ent-1",
          type: "Project",
          onRename,
          useRouterRefresh: true,
        }),
      );

      await act(async () => {
        await result.current.handleRename("New Name");
      });

      expect(mockRefresh).toHaveBeenCalled();
    });

    it("displays error toast and halts when onRename returns fail result", async () => {
      const onRename = vi.fn().mockResolvedValue({
        ok: false,
        error: { message: "Invalid name input" },
      });
      const { result } = renderHook(() =>
        useEntityOptions({
          id: "ent-1",
          type: "Project",
          onRename,
        }),
      );

      await act(async () => {
        await result.current.handleRename("Bad Name");
      });

      expect(mockToastError).toHaveBeenCalledWith("Invalid name input");
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    it("displays default error toast when onRename returns fail result with no message", async () => {
      const onRename = vi.fn().mockResolvedValue({
        ok: false,
        error: {},
      });
      const { result } = renderHook(() =>
        useEntityOptions({
          id: "ent-1",
          type: "Project",
          onRename,
        }),
      );

      await act(async () => {
        await result.current.handleRename("Bad Name");
      });

      expect(mockToastError).toHaveBeenCalledWith("Failed to rename project");
    });

    it("displays error toast and halts when onDelete returns fail result", async () => {
      const onDelete = vi.fn().mockResolvedValue({
        ok: false,
        error: { message: "Cannot delete project" },
      });
      const { result } = renderHook(() =>
        useEntityOptions({
          id: "ent-1",
          type: "Project",
          onDelete,
        }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockToastError).toHaveBeenCalledWith("Cannot delete project");
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    it("displays default error toast when onDelete returns fail result with no message", async () => {
      const onDelete = vi.fn().mockResolvedValue({
        ok: false,
        error: {},
      });
      const { result } = renderHook(() =>
        useEntityOptions({
          id: "ent-1",
          type: "Project",
          onDelete,
        }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockToastError).toHaveBeenCalledWith("Failed to delete project");
    });

    it("replaces route without refreshing deleted route when redirectPath is provided", async () => {
      const onDelete = vi.fn().mockResolvedValue({ ok: true });
      const onAfterMutation = vi.fn();
      const { result } = renderHook(() =>
        useEntityOptions({
          id: "chat-1",
          type: "Chat",
          onDelete,
          redirectPath: "/chats",
          useRouterRefresh: true,
          onAfterMutation,
        }),
      );

      await act(async () => {
        await result.current.handleDelete();
      });

      expect(mockReplace).toHaveBeenCalledWith("/chats");
      expect(mockRefresh).not.toHaveBeenCalled();
      expect(onAfterMutation).toHaveBeenCalledTimes(1);
    });
  });
});
