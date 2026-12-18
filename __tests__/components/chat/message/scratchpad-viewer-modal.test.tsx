import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getScratchpadFilesAction } from "@/actions/subagents/get-scratchpad";
import { ScratchpadViewerModal } from "@/components/chat/message/scratchpad-viewer-modal";

vi.mock("@/actions/subagents/get-scratchpad", () => ({
  getScratchpadFilesAction: vi.fn().mockResolvedValue({
    ok: true,
    value: [
      {
        id: "f-1",
        filePath: "notes/findings.md",
        content: "# Research Findings\nDetails here.",
        writtenByRole: "researcher",
        version: 2,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "f-2",
        filePath: "specs/architecture.json",
        content: '{\n  "version": "1.0"\n}',
        writtenByRole: "planner",
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  }),
}));

// Mock sonner toast
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("ScratchpadViewerModal", () => {
  afterEach(() => vi.restoreAllMocks());
  it("opens from its trigger, reports loading, and closes without a selected file", async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof getScratchpadFilesAction>>>();
    vi.mocked(getScratchpadFilesAction).mockReturnValueOnce(pending.promise);
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(<ScratchpadViewerModal messageId="msg" onOpenChange={onOpenChange} trigger={<button>Open files</button>} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open files" }));
    expect(onOpenChange).toHaveBeenNthCalledWith(1, true);
    expect(screen.getByText("Loading files...")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
    await act(async () => pending.resolve({ ok: true, value: [] }));
    expect(screen.getByText(/no scratchpad files/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenNthCalledWith(2, false);
  });

  it.each([
    [{ ok: false, error: { code: "INTERNAL", message: "Access denied", ref: "fixture" } }, false, "Access denied"],
    [{ ok: false, error: { code: "INTERNAL", message: "", ref: "fixture" } }, false, "Failed to load scratchpad files"],
    [new Error("Request interrupted"), true, "Request interrupted"],
    ["request interrupted", true, "Failed to load scratchpad files"],
  ])("reports loading errors and can refresh afterward (%j)", async (response, rejected, message) => {
    if (rejected) vi.mocked(getScratchpadFilesAction).mockRejectedValueOnce(response);
    else vi.mocked(getScratchpadFilesAction).mockResolvedValueOnce(response as Awaited<ReturnType<typeof getScratchpadFilesAction>>);
    render(<ScratchpadViewerModal messageId="msg" open />);
    expect(await screen.findByText(message)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Research Findings")).toBeInTheDocument();
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it("keeps the selected file when refreshing it", async () => {
    render(<ScratchpadViewerModal messageId="msg" open />);
    fireEvent.click(await screen.findByRole("button", { name: /architecture.json/ }));
    expect(screen.getByText(/"version": "1.0"/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
    expect(screen.getByText(/"version": "1.0"/)).toBeInTheDocument();
  });

  it("clears copied feedback after two seconds and handles a denied clipboard write", async () => {
    userEvent.setup();
    const clipboard = vi.spyOn(navigator.clipboard, "writeText")
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Denied"));
    render(<ScratchpadViewerModal messageId="msg" open />);
    const copy = await screen.findByRole("button", { name: "Copy" });
    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(copy); });
      expect(copy).toHaveTextContent("Copied");
      await act(() => vi.advanceTimersByTimeAsync(1000));
      await act(async () => { fireEvent.click(copy); });
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(copy).toHaveTextContent("Copied");
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(copy).toHaveTextContent("Copy");
      await act(async () => { fireEvent.click(copy); });
      expect(toast.error).toHaveBeenCalledWith("Failed to copy content");
    } finally {
      vi.useRealTimers();
      clipboard.mockRestore();
    }
  });

  it("ignores stale request rejection on navigation", async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof getScratchpadFilesAction>>>();
    vi.mocked(getScratchpadFilesAction).mockReturnValueOnce(pending.promise);
    const { rerender } = render(<ScratchpadViewerModal messageId="previous" open />);
    rerender(<ScratchpadViewerModal messageId="current" open />);
    expect(await screen.findByText("Research Findings")).toBeInTheDocument();
    await act(async () => pending.reject(new Error("Stale rejection")));
    expect(screen.queryByText("Stale rejection")).not.toBeInTheDocument();
    expect(screen.getByText("Research Findings")).toBeInTheDocument();
  });

  it("fetches and renders files when opened", async () => {
    render(
      <ScratchpadViewerModal messageId="msg-456" open={true} />,
    );

    expect(getScratchpadFilesAction).toHaveBeenCalledWith("msg-456");

    await waitFor(() => {
      expect(screen.getAllByText("notes/findings.md").length).toBeGreaterThan(0);
      expect(screen.getByText("specs/architecture.json")).toBeDefined();
      expect(screen.getByText("Research Findings")).toBeDefined();
    });
  });

  it("switches active file preview when another file is clicked", async () => {
    render(
      <ScratchpadViewerModal messageId="msg-456" open={true} />,
    );

    await waitFor(() => {
      expect(screen.getByText("specs/architecture.json")).toBeDefined();
    });

    const secondFileButton = screen.getByText("specs/architecture.json");
    fireEvent.click(secondFileButton);

    await waitFor(() => {
      expect(screen.getByText(/"version": "1.0"/)).toBeDefined();
    });
  });

  it("copies content to clipboard when copy button is clicked", async () => {
    userEvent.setup();
    const writeTextMock = vi.spyOn(navigator.clipboard, "writeText");

    render(
      <ScratchpadViewerModal messageId="msg-456" open={true} />,
    );

    await waitFor(() => {
      expect(screen.getByText("Copy")).toBeDefined();
    });

    const copyBtn = screen.getByText("Copy");
    fireEvent.click(copyBtn);

    expect(writeTextMock).toHaveBeenCalledWith(
      "# Research Findings\nDetails here.",
    );
  });

  it("calls getScratchpadFilesAction with chatId and messageId when chatId is provided", async () => {
    render(
      <ScratchpadViewerModal chatId="chat-999" messageId="msg-456" open={true} />,
    );

    expect(getScratchpadFilesAction).toHaveBeenCalledWith("chat-999", "msg-456");
  });

  it("handles streaming messageId safely without calling action", async () => {
    vi.mocked(getScratchpadFilesAction).mockClear();
    render(
      <ScratchpadViewerModal chatId="chat-999" messageId="streaming" open={true} />,
    );

    expect(getScratchpadFilesAction).not.toHaveBeenCalled();
    expect(screen.getByText("No scratchpad files recorded for this turn.")).toBeDefined();
  });

  it("caps rendered preview at 100,000 chars and shows truncation notice for huge files", async () => {
    vi.mocked(getScratchpadFilesAction).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "f-huge",
          filePath: "huge.md",
          content: "X".repeat(120_000),
          writtenByRole: "worker",
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    render(
      <ScratchpadViewerModal chatId="chat-1" messageId="msg-huge" open={true} />,
    );

    expect(
      await screen.findByText(/Preview truncated at 100,000 characters/i),
    ).toBeDefined();
  });

  it("ignores stale out-of-order fetchFiles responses when a newer request resolves first", async () => {
    let resolveFirst!: (value: any) => void;
    let resolveSecond!: (value: any) => void;
    const firstPromise = new Promise((r) => {
      resolveFirst = r;
    });
    const secondPromise = new Promise((r) => {
      resolveSecond = r;
    });

    vi.mocked(getScratchpadFilesAction)
      .mockReturnValueOnce(firstPromise as any)
      .mockReturnValueOnce(secondPromise as any);

    const { rerender } = render(
      <ScratchpadViewerModal chatId="chat-1" messageId="msg-race-1" open={true} />,
    );

    // Changing messageId triggers a second fetch while the first is still in flight
    rerender(
      <ScratchpadViewerModal chatId="chat-1" messageId="msg-race-2" open={true} />,
    );

    // Newer request resolves first with fresh.md
    resolveSecond({
      ok: true,
      value: [
        {
          id: "f-fresh",
          filePath: "fresh.md",
          content: "Fresh content",
          writtenByRole: "worker",
          version: 2,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    expect(await screen.findAllByText("fresh.md")).not.toHaveLength(0);

    // Stale first request resolves later with stale.md — must be ignored
    resolveFirst({
      ok: true,
      value: [
        {
          id: "f-stale",
          filePath: "stale.md",
          content: "Stale content",
          writtenByRole: "worker",
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    await waitFor(() => {
      expect(screen.queryByText("stale.md")).toBeNull();
    });
    expect(screen.getAllByText("fresh.md").length).toBeGreaterThan(0);
  });

  it("clears pending copy timeout on unmount", async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    userEvent.setup();
    const writeTextMock = vi.spyOn(navigator.clipboard, "writeText");

    const { unmount } = render(
      <ScratchpadViewerModal messageId="msg-456" open={true} />,
    );

    const copyBtn = await screen.findByText("Copy");
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeTextMock).toHaveBeenCalled());

    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    clearTimeoutSpy.mockRestore();
  });
});
