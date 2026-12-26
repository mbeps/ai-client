import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const capturedProps: Array<Record<string, unknown>> = [];
let blockNoteViewMountCount = 0;
let blockNoteViewUnmountCount = 0;

const mockBlocksToMarkdownLossy = vi.fn().mockResolvedValue("# Updated Markdown");
const mockTryParseMarkdownToBlocks = vi.fn().mockImplementation(async (content: string) => [
  { id: "b1", type: "paragraph", content },
]);

vi.mock("@blocknote/react", () => ({
  useCreateBlockNote: vi.fn().mockImplementation(({ initialContent }) => ({
    document: initialContent ?? [],
    blocksToMarkdownLossy: mockBlocksToMarkdownLossy,
  })),
}));

vi.mock("@blocknote/mantine", () => ({
  BlockNoteView: (props: Record<string, unknown>) => {
    useEffect(() => {
      blockNoteViewMountCount++;
      return () => {
        blockNoteViewUnmountCount++;
      };
    }, []);
    capturedProps.push(props);
    return <div data-testid="blocknote-view" />;
  },
}));

vi.mock("@blocknote/core", () => ({
  BlockNoteEditor: {
    create: () => ({
      tryParseMarkdownToBlocks: mockTryParseMarkdownToBlocks,
    }),
  },
}));

vi.mock("@blocknote/mantine/style.css", () => ({}));
vi.mock("@blocknote/core/fonts/inter.css", () => ({}));

const mockLogError = vi.hoisted(() => vi.fn());

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    error: mockLogError,
    warn: vi.fn(),
    info: vi.fn(),
  }),
}));

const mockUseTheme = vi.fn().mockReturnValue({
  resolvedTheme: "light",
  theme: "light",
  setTheme: vi.fn(),
});

vi.mock("next-themes", () => ({
  useTheme: () => mockUseTheme(),
}));

import { MarkdownView } from "@/components/chat/artifacts/markdown-view";
import type { MarkdownViewFlushFn } from "@/types/components/chat/artifacts/markdown-view";
import { useCreateBlockNote } from "@blocknote/react";

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  capturedProps.length = 0;
  blockNoteViewMountCount = 0;
  blockNoteViewUnmountCount = 0;
  vi.clearAllMocks();
  mockUseTheme.mockReturnValue({
    resolvedTheme: "light",
    theme: "light",
    setTheme: vi.fn(),
  });
  mockBlocksToMarkdownLossy.mockResolvedValue("# Updated Markdown");
  mockTryParseMarkdownToBlocks.mockImplementation(async (content: string) => [
    { id: "b1", type: "paragraph", content },
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MarkdownView — theme", () => {
  it("passes light theme to BlockNoteView when resolvedTheme is light", async () => {
    mockUseTheme.mockReturnValue({
      resolvedTheme: "light",
      theme: "light",
      setTheme: vi.fn(),
    });

    await act(async () => {
      render(<MarkdownView content="# Hello" />);
    });
    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));
    const last = capturedProps[capturedProps.length - 1];
    expect(last.theme).toBe("light");
  });

  it("passes dark theme to BlockNoteView when resolvedTheme is dark", async () => {
    mockUseTheme.mockReturnValue({
      resolvedTheme: "dark",
      theme: "dark",
      setTheme: vi.fn(),
    });

    await act(async () => {
      render(<MarkdownView content="# Hello Dark" />);
    });
    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));
    const last = capturedProps[capturedProps.length - 1];
    expect(last.theme).toBe("dark");
  });
});

describe("MarkdownView — editor remount prevention and lifecycle", () => {
  it("does not unmount BlockNoteEditor or re-parse markdown when content updates from its own onUpdate", async () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();

    let utils: ReturnType<typeof render>;
    await act(async () => {
      utils = render(
        <MarkdownView id="art-1" content="# Initial Content" onUpdate={onUpdate} />,
      );
    });

    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledTimes(1);
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledWith("# Initial Content");
    expect(blockNoteViewMountCount).toBe(1);
    expect(blockNoteViewUnmountCount).toBe(0);

    // Simulate user typing: BlockNoteView triggers onChange
    const lastProps = capturedProps[capturedProps.length - 1];
    const onChange = lastProps.onChange as () => void;
    expect(onChange).toBeDefined();

    act(() => {
      onChange();
    });

    // Advance 1000ms debounce
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(mockBlocksToMarkdownLossy).toHaveBeenCalled();
    expect(onUpdate).toHaveBeenCalledWith("# Updated Markdown");

    // Parent re-renders MarkdownView with updated content
    await act(async () => {
      utils.rerender(
        <MarkdownView id="art-1" content="# Updated Markdown" onUpdate={onUpdate} />,
      );
    });

    // Ensure parser was NOT called again and BlockNoteView was NOT unmounted
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledTimes(1);
    expect(blockNoteViewUnmountCount).toBe(0);
    expect(screen.queryByTestId("loader")).toBeNull();
  });

  it("updates BlockNoteEditor with new blocks when content changes externally for the same artifact id", async () => {
    let utils: ReturnType<typeof render>;
    await act(async () => {
      utils = render(
        <MarkdownView id="art-1" content="# Initial Content" />,
      );
    });

    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledTimes(1);
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledWith("# Initial Content");
    expect(useCreateBlockNote).toHaveBeenCalledTimes(1);
    expect(useCreateBlockNote).toHaveBeenCalledWith({
      initialContent: [{ id: "b1", type: "paragraph", content: "# Initial Content" }],
    });
    expect(blockNoteViewMountCount).toBe(1);

    // External update arrives for the same artifact id (e.g. LLM tool update or Raw mode edit)
    await act(async () => {
      utils.rerender(
        <MarkdownView id="art-1" content="# External Update" />,
      );
    });

    await vi.waitFor(() =>
      expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledWith("# External Update"),
    );
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledTimes(2);

    // BlockNoteEditor should remount and re-initialize with the newly parsed external blocks
    await vi.waitFor(() => {
      expect(blockNoteViewMountCount).toBe(2);
    });
    expect(blockNoteViewUnmountCount).toBe(1);
    expect(useCreateBlockNote).toHaveBeenLastCalledWith({
      initialContent: [{ id: "b1", type: "paragraph", content: "# External Update" }],
    });
  });

  it("updates BlockNoteEditor with new blocks when id is undefined and content changes externally", async () => {
    let utils: ReturnType<typeof render>;
    await act(async () => {
      utils = render(
        <MarkdownView content="# Static Content One" />,
      );
    });

    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledWith("# Static Content One");
    expect(blockNoteViewMountCount).toBe(1);

    await act(async () => {
      utils.rerender(
        <MarkdownView content="# Static Content Two" />,
      );
    });

    await vi.waitFor(() => {
      expect(blockNoteViewMountCount).toBe(2);
    });
    expect(blockNoteViewUnmountCount).toBe(1);
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledWith("# Static Content Two");
    expect(useCreateBlockNote).toHaveBeenLastCalledWith({
      initialContent: [{ id: "b1", type: "paragraph", content: "# Static Content Two" }],
    });
  });

  it("allows user edits after an external update without unnecessary remounts", async () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();

    let utils: ReturnType<typeof render>;
    await act(async () => {
      utils = render(
        <MarkdownView id="art-mixed" content="# Step 1" onUpdate={onUpdate} />,
      );
    });

    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));
    expect(blockNoteViewMountCount).toBe(1);
    expect(blockNoteViewUnmountCount).toBe(0);

    // External update arrives (e.g. LLM tool update)
    await act(async () => {
      utils.rerender(
        <MarkdownView id="art-mixed" content="# Step 2 (LLM)" onUpdate={onUpdate} />,
      );
    });

    await vi.waitFor(() => expect(blockNoteViewMountCount).toBe(2));
    expect(blockNoteViewUnmountCount).toBe(1);

    // Now user types in the new editor instance
    const lastProps = capturedProps[capturedProps.length - 1];
    const onChange = lastProps.onChange as () => void;
    expect(onChange).toBeDefined();

    act(() => {
      onChange();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(onUpdate).toHaveBeenCalledWith("# Updated Markdown");

    // Parent re-renders with the user's updated markdown
    await act(async () => {
      utils.rerender(
        <MarkdownView id="art-mixed" content="# Updated Markdown" onUpdate={onUpdate} />,
      );
    });

    // Should NOT remount or re-parse on user's own edit
    expect(blockNoteViewMountCount).toBe(2);
    expect(blockNoteViewUnmountCount).toBe(1);
  });

  it("resets parsedBlocks and re-parses when artifact id changes", async () => {
    const onUpdate = vi.fn();

    let utils: ReturnType<typeof render>;
    await act(async () => {
      utils = render(
        <MarkdownView id="art-1" content="# Artifact One" onUpdate={onUpdate} />,
      );
    });

    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledWith("# Artifact One");
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledTimes(1);

    // Switch artifact id
    await act(async () => {
      utils.rerender(
        <MarkdownView id="art-2" content="# Artifact Two" onUpdate={onUpdate} />,
      );
    });

    await vi.waitFor(() =>
      expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledWith("# Artifact Two"),
    );
    expect(mockTryParseMarkdownToBlocks).toHaveBeenCalledTimes(2);
  });

  it("handles parse error gracefully by logging error and setting empty blocks", async () => {
    const parseError = new Error("Parse failure");
    mockTryParseMarkdownToBlocks.mockRejectedValueOnce(parseError);

    await act(async () => {
      render(<MarkdownView id="art-err" content="# Broken" />);
    });

    await vi.waitFor(() => {
      expect(mockLogError).toHaveBeenCalledWith("Failed to parse markdown", {
        error: parseError,
      });
    });
    // Even on error, it renders BlockNoteEditor with empty blocks
    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));
  });

  it("handles markdown serialization error in BlockNoteEditor gracefully", async () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const serializeError = new Error("Serialize failed");
    mockBlocksToMarkdownLossy.mockRejectedValueOnce(serializeError);

    await act(async () => {
      render(<MarkdownView id="art-ser" content="# Test" onUpdate={onUpdate} />);
    });
    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));

    const onChange = capturedProps[capturedProps.length - 1].onChange as () => void;
    act(() => {
      onChange();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(mockLogError).toHaveBeenCalledWith(
      "Failed to serialize markdown blocks",
      { error: serializeError },
    );
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("flushes pending debounced edits immediately via flushRef and cancels timer", async () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const flushRef: { current: MarkdownViewFlushFn | null } = { current: null };

    await act(async () => {
      render(
        <MarkdownView
          id="art-flush"
          content="# Initial"
          onUpdate={onUpdate}
          flushRef={flushRef}
        />,
      );
    });
    await vi.waitFor(() => expect(flushRef.current).not.toBeNull());

    // No pending edit yet -> flush returns null synchronously
    expect(flushRef.current?.()).toBeNull();

    const onChange = capturedProps[capturedProps.length - 1]
      .onChange as () => void;
    act(() => {
      onChange();
    });

    // Flush immediately before 1000ms timer expires
    let flushedMarkdown: string | null | undefined;
    await act(async () => {
      const pending = flushRef.current?.();
      expect(pending).not.toBeNull();
      flushedMarkdown = await pending;
    });

    expect(flushedMarkdown).toBe("# Updated Markdown");
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith("# Updated Markdown");

    // Advancing timers should NOT trigger a duplicate onUpdate
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("does not redundantly re-flush after debounced timer already fired", async () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const flushRef: { current: MarkdownViewFlushFn | null } = { current: null };

    await act(async () => {
      render(
        <MarkdownView
          id="art-debounce-clear"
          content="# Initial"
          onUpdate={onUpdate}
          flushRef={flushRef}
        />,
      );
    });
    await vi.waitFor(() => expect(flushRef.current).not.toBeNull());

    const onChange = capturedProps[capturedProps.length - 1]
      .onChange as () => void;
    act(() => {
      onChange();
    });

    // Let debounce fire naturally
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Subsequent flushPending should see no pending timer and return null
    expect(flushRef.current?.()).toBeNull();
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("flushes pending edits on container blur leaving editor", async () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();

    await act(async () => {
      render(
        <MarkdownView
          id="art-blur"
          content="# Initial"
          onUpdate={onUpdate}
        />,
      );
    });
    await vi.waitFor(() => expect(capturedProps.length).toBeGreaterThan(0));

    const view = screen.getByTestId("blocknote-view");
    const wrapper = view.parentElement as HTMLElement;
    const onChange = capturedProps[capturedProps.length - 1]
      .onChange as () => void;

    act(() => {
      onChange();
    });

    // Internal focus move does not flush
    fireEvent.blur(wrapper, { relatedTarget: view });
    expect(onUpdate).not.toHaveBeenCalled();

    // Blur outside wrapper flushes immediately
    await act(async () => {
      fireEvent.blur(wrapper, { relatedTarget: document.body });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onUpdate).toHaveBeenCalledWith("# Updated Markdown");
  });
});
