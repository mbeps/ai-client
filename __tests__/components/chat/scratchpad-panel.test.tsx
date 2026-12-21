import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getScratchpadFilesAction } from "@/actions/subagents/get-scratchpad";
import { ScratchpadPanel } from "@/components/chat/scratchpad-panel";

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

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("ScratchpadPanel", () => {
  it("fetches and renders files on mount", async () => {
    render(<ScratchpadPanel messageId="msg-456" />);

    expect(getScratchpadFilesAction).toHaveBeenCalledWith("msg-456");

    await waitFor(() => {
      expect(screen.getAllByText("notes/findings.md").length).toBeGreaterThan(
        0,
      );
      expect(screen.getByText("specs/architecture.json")).toBeDefined();
      expect(screen.getByText("Research Findings")).toBeDefined();
    });
  });

  it("switches active file preview when another file is clicked", async () => {
    render(<ScratchpadPanel messageId="msg-456" />);

    await waitFor(() => {
      expect(screen.getByText("specs/architecture.json")).toBeDefined();
    });

    fireEvent.click(screen.getByText("specs/architecture.json"));

    await waitFor(() => {
      expect(screen.getByText(/version/)).toBeDefined();
    });
  });

  it("passes chatId to getScratchpadFilesAction when provided", async () => {
    render(<ScratchpadPanel chatId="chat-999" messageId="msg-456" />);

    await waitFor(() => {
      expect(getScratchpadFilesAction).toHaveBeenCalledWith(
        "chat-999",
        "msg-456",
      );
    });
  });

  it("skips fetching for streaming messageId", async () => {
    vi.mocked(getScratchpadFilesAction).mockClear();
    render(<ScratchpadPanel chatId="chat-999" messageId="streaming" />);

    await waitFor(() => {
      expect(
        screen.getByText("No scratchpad files recorded for this turn."),
      ).toBeDefined();
    });
    expect(getScratchpadFilesAction).not.toHaveBeenCalled();
  });

  it("shows error state when fetching fails", async () => {
    vi.mocked(getScratchpadFilesAction).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "Boom" },
    } as Awaited<ReturnType<typeof getScratchpadFilesAction>>);

    render(<ScratchpadPanel messageId="msg-err" />);

    await waitFor(() => {
      expect(screen.getByText("Boom")).toBeDefined();
    });
  });

  it("truncates preview for content over 100,000 characters", async () => {
    const huge = "x".repeat(100_001);
    vi.mocked(getScratchpadFilesAction).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "f-huge",
          filePath: "huge.txt",
          content: huge,
          writtenByRole: "worker",
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    } as Awaited<ReturnType<typeof getScratchpadFilesAction>>);

    render(<ScratchpadPanel chatId="chat-1" messageId="msg-huge" />);

    await waitFor(() => {
      expect(
        screen.getByText(/Preview truncated at 100,000 characters/),
      ).toBeDefined();
    });
  });

  it("ignores stale responses when messageId changes quickly", async () => {
    let resolveFirst!: (val: unknown) => void;
    let resolveSecond!: (val: unknown) => void;

    vi.mocked(getScratchpadFilesAction)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }) as ReturnType<typeof getScratchpadFilesAction>,
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }) as ReturnType<typeof getScratchpadFilesAction>,
      );

    const { rerender } = render(
      <ScratchpadPanel chatId="chat-1" messageId="msg-race-1" />,
    );
    rerender(<ScratchpadPanel chatId="chat-1" messageId="msg-race-2" />);

    resolveSecond({
      ok: true,
      value: [
        {
          id: "f-2",
          filePath: "second.md",
          content: "Second content",
          writtenByRole: "worker",
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    await waitFor(() => {
      expect(screen.getAllByText("second.md").length).toBeGreaterThan(0);
    });

    resolveFirst({
      ok: true,
      value: [
        {
          id: "f-1",
          filePath: "first.md",
          content: "First content",
          writtenByRole: "worker",
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    await waitFor(() => {
      expect(screen.queryByText("first.md")).toBeNull();
      expect(screen.getAllByText("second.md").length).toBeGreaterThan(0);
    });
  });

  it("copies active file content to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<ScratchpadPanel messageId="msg-456" />);

    await waitFor(() => {
      expect(screen.getByText("Copy")).toBeDefined();
    });

    fireEvent.click(screen.getByText("Copy"));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "# Research Findings\nDetails here.",
      );
    });
  });
});
