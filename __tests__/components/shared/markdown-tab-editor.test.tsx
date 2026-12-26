import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Mock CSS imports for jsdom
vi.mock("katex/dist/katex.min.css", () => ({}));
vi.mock("@blocknote/mantine/style.css", () => ({}));
vi.mock("@blocknote/core/fonts/inter.css", () => ({}));

const {
  mockDocument,
  mockReplaceBlocks,
  mockTryParseMarkdownToBlocks,
  mockBlocksToMarkdownLossy,
  mockCoreTryParseMarkdownToBlocks,
  mockUseTheme,
} = vi.hoisted(() => ({
  mockDocument: [
    { id: "1", type: "paragraph", props: {}, content: [], children: [] },
  ],
  mockReplaceBlocks: vi.fn(),
  mockTryParseMarkdownToBlocks: vi.fn(),
  mockBlocksToMarkdownLossy: vi.fn(),
  mockCoreTryParseMarkdownToBlocks: vi.fn(),
  mockUseTheme: vi.fn(() => ({
    resolvedTheme: "light",
    theme: "light",
    setTheme: vi.fn(),
  })),
}));

vi.mock("@blocknote/react", () => ({
  useCreateBlockNote: vi.fn(() => ({
    document: mockDocument,
    blocksToMarkdownLossy: mockBlocksToMarkdownLossy,
    replaceBlocks: mockReplaceBlocks,
    tryParseMarkdownToBlocks: mockTryParseMarkdownToBlocks,
  })),
}));

vi.mock("@blocknote/mantine", () => ({
  BlockNoteView: (props: any) => (
    <div
      data-testid="blocknote-view"
      data-theme={props.theme}
      onClick={() => props.onChange?.()}
    >
      BlockNote View Mock
    </div>
  ),
}));

vi.mock("@blocknote/core", () => ({
  BlockNoteEditor: {
    create: () => ({
      tryParseMarkdownToBlocks: mockCoreTryParseMarkdownToBlocks,
      blocksToMarkdownLossy: vi
        .fn()
        .mockResolvedValue("Updated BlockNote text"),
    }),
  },
}));

vi.mock("next-themes", () => ({
  useTheme: () => mockUseTheme(),
}));

import { MarkdownTabEditor } from "@/components/shared/markdown-tab-editor";

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

describe("MarkdownTabEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTryParseMarkdownToBlocks.mockResolvedValue(mockDocument);
    mockCoreTryParseMarkdownToBlocks.mockResolvedValue(mockDocument);
    mockBlocksToMarkdownLossy.mockResolvedValue("Updated BlockNote text");
    mockUseTheme.mockReturnValue({
      resolvedTheme: "light",
      theme: "light",
      setTheme: vi.fn(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });
  it("renders all three tabs (Rich Text, Raw Text, Preview)", () => {
    render(<MarkdownTabEditor value="# Hello World" onChange={vi.fn()} />);

    expect(screen.getByRole("tab", { name: /rich text/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /raw text/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /preview/i })).toBeInTheDocument();
  });

  it("renders Rich Text (BlockNote) editor by default", async () => {
    render(
      <MarkdownTabEditor value="# Some markdown content" onChange={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toBeInTheDocument();
    });
  });

  it("switches to Raw Text tab and triggers onChange when typing", async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();
    render(
      <MarkdownTabEditor
        value="Initial content"
        onChange={handleChange}
        placeholder="Enter prompt..."
      />,
    );

    const rawTab = screen.getByRole("tab", { name: /raw text/i });
    await user.click(rawTab);

    const textarea = screen.getByPlaceholderText("Enter prompt...");
    expect(textarea).toBeInTheDocument();
    expect(textarea).toHaveValue("Initial content");

    fireEvent.change(textarea, { target: { value: "New content typed" } });
    expect(handleChange).toHaveBeenCalledWith("New content typed");
  });

  it("switches to Preview tab and renders markdown", async () => {
    const user = userEvent.setup();
    render(
      <MarkdownTabEditor
        value="# Heading 1\n**Bold text**"
        onChange={vi.fn()}
      />,
    );

    const previewTab = screen.getByRole("tab", { name: /preview/i });
    await user.click(previewTab);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Heading 1",
    );
    expect(screen.getByText("Bold text")).toBeInTheDocument();
  });

  it("shows empty placeholder in preview tab when value is empty", async () => {
    const user = userEvent.setup();
    render(<MarkdownTabEditor value="" onChange={vi.fn()} />);

    const previewTab = screen.getByRole("tab", { name: /preview/i });
    await user.click(previewTab);

    expect(
      screen.getByText(/no markdown content to preview/i),
    ).toBeInTheDocument();
  });

  it("triggers debounced onChange on Rich Text edit", async () => {
    const handleChange = vi.fn();

    render(
      <MarkdownTabEditor
        value="# Some content"
        onChange={handleChange}
        defaultTab="rich"
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toBeInTheDocument();
    });

    const blocknoteView = screen.getByTestId("blocknote-view");
    fireEvent.click(blocknoteView);

    await waitFor(
      () => {
        expect(handleChange).toHaveBeenCalledWith("Updated BlockNote text");
      },
      { timeout: 1000 },
    );
  });

  it("updates BlockNote editor when value prop changes externally", async () => {
    const { rerender } = render(
      <MarkdownTabEditor value="# Initial content" onChange={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toBeInTheDocument();
    });

    mockReplaceBlocks.mockClear();

    rerender(
      <MarkdownTabEditor value="# External update" onChange={vi.fn()} />,
    );

    await waitFor(() => {
      expect(mockReplaceBlocks).toHaveBeenCalled();
    });
  });

  it("uses dark:bg-transparent on raw textarea to match editor card surface in dark mode", async () => {
    const user = userEvent.setup();
    render(
      <MarkdownTabEditor
        value="Raw text"
        onChange={vi.fn()}
        placeholder="Raw placeholder"
      />,
    );

    await user.click(screen.getByRole("tab", { name: /raw text/i }));
    const textarea = screen.getByPlaceholderText("Raw placeholder");
    expect(textarea).toHaveClass("bg-transparent", "dark:bg-transparent");
  });

  it("preserves 300ms debounce across parent re-renders with new onChange references", async () => {
    vi.useFakeTimers();
    const firstOnChange = vi.fn();
    const secondOnChange = vi.fn();

    const { rerender } = render(
      <MarkdownTabEditor
        value="# Initial"
        onChange={firstOnChange}
        defaultTab="blocknote"
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const view = screen.getByTestId("blocknote-view");
    fireEvent.click(view);

    await act(async () => {
      vi.advanceTimersByTime(150);
    });

    // Second edit before 300ms resets the previous timer (clearTimeout)
    fireEvent.click(view);

    await act(async () => {
      vi.advanceTimersByTime(150);
    });

    // Re-render with a fresh inline onChange before debounce finishes
    rerender(
      <MarkdownTabEditor
        value="# Initial"
        onChange={secondOnChange}
        defaultTab="blocknote"
      />,
    );

    expect(firstOnChange).not.toHaveBeenCalled();
    expect(secondOnChange).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(160);
      await Promise.resolve();
    });

    expect(firstOnChange).not.toHaveBeenCalled();
    expect(secondOnChange).toHaveBeenCalledTimes(1);
    expect(secondOnChange).toHaveBeenCalledWith("Updated BlockNote text");
  });

  it("ignores stale async debounce resolution after unmount (mountedRef guard)", async () => {
    vi.useFakeTimers();
    let resolveSerialize!: (val: string) => void;
    mockBlocksToMarkdownLossy.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveSerialize = resolve;
        }),
    );

    const handleChange = vi.fn();
    const { unmount } = render(
      <MarkdownTabEditor value="# Initial" onChange={handleChange} />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    fireEvent.click(screen.getByTestId("blocknote-view"));

    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    unmount();

    await act(async () => {
      resolveSerialize("Stale resolved text");
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(handleChange).not.toHaveBeenCalledWith("Stale resolved text");
  });

  it("flushes pending blocks on unmount (both sync string and async promise)", async () => {
    const firstOnChange = vi.fn();
    mockBlocksToMarkdownLossy.mockReturnValueOnce("Sync flushed text");

    const { unmount: unmount1 } = render(
      <MarkdownTabEditor value="# A" onChange={firstOnChange} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("blocknote-view"));
    unmount1();
    expect(firstOnChange).toHaveBeenCalledWith("Sync flushed text");

    const secondOnChange = vi.fn();
    mockBlocksToMarkdownLossy.mockResolvedValueOnce("Async flushed text");
    const { unmount: unmount2 } = render(
      <MarkdownTabEditor value="# B" onChange={secondOnChange} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("blocknote-view"));
    unmount2();
    await waitFor(() => {
      expect(secondOnChange).toHaveBeenCalledWith("Async flushed text");
    });
  });

  it("ignores async unmount flush when blocksToMarkdownLossy resolves to non-string", async () => {
    const thirdOnChange = vi.fn();
    mockBlocksToMarkdownLossy.mockResolvedValueOnce(undefined);
    const { unmount: unmount3 } = render(
      <MarkdownTabEditor value="# C" onChange={thirdOnChange} />,
    );
    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("blocknote-view"));
    unmount3();
    await Promise.resolve();
    expect(thirdOnChange).not.toHaveBeenCalled();
  });

  it("cancels pending async parse and external sync on unmount", async () => {
    let resolveParse!: (blocks: any[]) => void;
    mockCoreTryParseMarkdownToBlocks.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveParse = resolve;
        }),
    );

    const { unmount: unmountWhileParsing } = render(
      <MarkdownTabEditor value="# Initial" onChange={vi.fn()} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    unmountWhileParsing();
    await act(async () => {
      resolveParse(mockDocument);
      await Promise.resolve();
    });

    let rejectParse!: (err: Error) => void;
    mockCoreTryParseMarkdownToBlocks.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectParse = reject;
        }),
    );
    const { unmount: unmountWhileRejecting } = render(
      <MarkdownTabEditor value="# Initial 2" onChange={vi.fn()} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    unmountWhileRejecting();
    await act(async () => {
      rejectParse(new Error("late reject"));
      await Promise.resolve();
    });

    // Unmount during external sync
    let resolveSync!: (blocks: any[]) => void;
    const { rerender, unmount: unmountSync } = render(
      <MarkdownTabEditor value="# Sync 1" onChange={vi.fn()} />,
    );
    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toBeInTheDocument();
    });
    mockTryParseMarkdownToBlocks.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSync = resolve;
        }),
    );
    mockReplaceBlocks.mockClear();
    rerender(<MarkdownTabEditor value="# Sync 2" onChange={vi.fn()} />);
    unmountSync();
    await act(async () => {
      resolveSync(mockDocument);
      await Promise.resolve();
    });
    expect(mockReplaceBlocks).not.toHaveBeenCalled();
  });

  it("syncs external prop changes that occur during initial async BlockNote mount", async () => {
    let resolveInitialParse!: (blocks: any[]) => void;
    mockCoreTryParseMarkdownToBlocks.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInitialParse = resolve;
        }),
    );

    const { rerender } = render(
      <MarkdownTabEditor value="# Initial" onChange={vi.fn()} />,
    );

    await act(async () => {
      await Promise.resolve();
    });

    rerender(
      <MarkdownTabEditor value="# Updated during mount" onChange={vi.fn()} />,
    );

    await act(async () => {
      resolveInitialParse(mockDocument);
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledWith(
        "# Updated during mount",
      );
      expect(mockReplaceBlocks).toHaveBeenCalled();
    });
  });

  it("handles dark theme, empty parsed blocks fallback, and parse/serialize error catches", async () => {
    mockUseTheme.mockReturnValue({
      resolvedTheme: "dark",
      theme: "dark",
      setTheme: vi.fn(),
    });
    mockCoreTryParseMarkdownToBlocks.mockRejectedValueOnce(
      new Error("Mount parse fail"),
    );

    const { rerender } = render(
      <MarkdownTabEditor value="# Initial" onChange={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toHaveAttribute(
        "data-theme",
        "dark",
      );
    });

    // External update returning empty array triggers empty paragraph fallback
    mockTryParseMarkdownToBlocks.mockResolvedValueOnce([]);
    rerender(<MarkdownTabEditor value="" onChange={vi.fn()} />);

    await waitFor(() => {
      expect(mockReplaceBlocks).toHaveBeenCalledWith(mockDocument, [
        { type: "paragraph", content: [] },
      ]);
    });

    // External update error catch
    mockTryParseMarkdownToBlocks.mockRejectedValueOnce(
      new Error("Sync fail"),
    );
    rerender(<MarkdownTabEditor value="# Trigger sync err" onChange={vi.fn()} />);

    // Debounce serialize error catch
    vi.useFakeTimers();
    mockBlocksToMarkdownLossy.mockRejectedValueOnce(new Error("Serialize fail"));
    fireEvent.click(screen.getByTestId("blocknote-view"));
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });
    vi.useRealTimers();

    // Unmount flush error catch
    mockBlocksToMarkdownLossy.mockImplementationOnce(() => {
      throw new Error("Unmount flush fail");
    });
    const { unmount } = render(
      <MarkdownTabEditor value="# C" onChange={vi.fn()} />,
    );
    await waitFor(() => {
      expect(screen.getAllByTestId("blocknote-view").length).toBeGreaterThan(0);
    });
    const views = screen.getAllByTestId("blocknote-view");
    fireEvent.click(views[views.length - 1]);
    unmount();
  });

  it("flushes pending edits on container blur leaving editor", async () => {
    const handleChange = vi.fn();
    mockBlocksToMarkdownLossy.mockResolvedValueOnce("Blur flushed text");

    render(<MarkdownTabEditor value="# Blur" onChange={handleChange} />);

    await waitFor(() => {
      expect(screen.getByTestId("blocknote-view")).toBeInTheDocument();
    });

    const view = screen.getByTestId("blocknote-view");
    const wrapper = view.parentElement as HTMLElement;
    fireEvent.click(view);

    // Focus moving within wrapper does not flush
    fireEvent.blur(wrapper, { relatedTarget: view });
    expect(handleChange).not.toHaveBeenCalled();

    // Focus leaving wrapper flushes immediately
    fireEvent.blur(wrapper, { relatedTarget: document.body });
    await waitFor(() => {
      expect(handleChange).toHaveBeenCalledWith("Blur flushed text");
    });
  });
});
