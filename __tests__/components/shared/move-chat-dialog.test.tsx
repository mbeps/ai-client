import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MoveChatDialog } from "@/components/shared/move-chat-dialog";

const mockMoveChatDb = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({ error: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
  },
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (
    selector: (s: {
      projects: Array<{ id: string; name: string }>;
      moveChatDb: typeof mockMoveChatDb;
    }) => unknown,
  ) =>
    selector({
      projects: [
        { id: "proj-1", name: "Project One" },
        { id: "proj-2", name: "Project Two" },
      ],
      moveChatDb: mockMoveChatDb,
    }),
}));

describe("MoveChatDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows error toast and stays open when moveChatDb returns { ok: false }", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    mockMoveChatDb.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Move failed" },
    });

    render(
      <MoveChatDialog
        isOpen={true}
        onClose={onClose}
        chatId="chat-1"
        currentProjectId={null}
      />,
    );

    await user.click(screen.getByText("Project One"));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Move failed");
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows success toast and closes when moveChatDb succeeds", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    mockMoveChatDb.mockResolvedValueOnce({ ok: true, value: undefined });

    render(
      <MoveChatDialog
        isOpen={true}
        onClose={onClose}
        chatId="chat-1"
        currentProjectId={null}
      />,
    );

    await user.click(screen.getByText("Project One"));

    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith("Chat moved to project");
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("blocks closing via Escape while isLoading is true", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    let resolveMove!: (val: { ok: true; value: undefined }) => void;
    mockMoveChatDb.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMove = resolve;
        }),
    );

    render(
      <MoveChatDialog
        isOpen={true}
        onClose={onClose}
        chatId="chat-1"
        currentProjectId={null}
      />,
    );

    await user.click(screen.getByText("Project One"));
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    resolveMove({ ok: true, value: undefined });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
