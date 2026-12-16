import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

vi.mock("katex/dist/katex.min.css", () => ({}));
vi.mock("@blocknote/mantine/style.css", () => ({}));
vi.mock("@blocknote/core/fonts/inter.css", () => ({}));

vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (val: string) => void;
    placeholder?: string;
  }) => (
    <textarea
      aria-label="prompt-content-editor"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const mockPush = vi.hoisted(() => vi.fn());
const mockRefresh = vi.hoisted(() => vi.fn());
const mockNotFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
let currentParamId = "prompt-1";
let currentQueryTab = "details";
const mockSetTab = vi.fn((newTab: string) => {
  currentQueryTab = newTab;
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: currentParamId }),
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  notFound: () => mockNotFound(),
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: vi.fn().mockReturnValue({
      withOptions: vi.fn().mockReturnValue({}),
    }),
  },
  useQueryState: vi.fn((_key, _options) => [currentQueryTab, mockSetTab]),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/actions/prompts/update-prompt", () => ({
  updatePrompt: vi.fn(),
}));

vi.mock("@/actions/prompts/delete-prompt", () => ({
  deletePrompt: vi.fn(),
}));

import { deletePrompt } from "@/actions/prompts/delete-prompt";
import { updatePrompt } from "@/actions/prompts/update-prompt";
import PromptDetailPage from "@/app/settings/prompts/[id]/page";
import { useAppStore } from "@/lib/store/use-app-store";

class TestErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return <div data-testid="error-boundary">{this.state.error.message}</div>;
    }
    return this.props.children;
  }
}

describe("PromptDetailPage", () => {
  const mockPrompt = {
    id: "prompt-1",
    userId: "user-1",
    title: "Markdown Converter",
    shortcut: "markdown-converter",
    content: "Convert text into markdown",
    projectIds: [],
    agentIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockProjects = [
    {
      id: "proj-1",
      userId: "user-1",
      name: "Alpha Project",
      description: "Description",
      globalPrompt: "",
      tools: [],
      skillMode: "dynamic" as const,
      skillIds: [],
      promptMode: "all" as const,
      promptIds: [],
      knowledgebaseId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const mockAgents = [
    {
      id: "asst-1",
      userId: "user-1",
      name: "Beta Assistant",
      description: "Description",
      prompt: "",
      tools: [],
      skillMode: "dynamic" as const,
      skillIds: [],
      promptMode: "all" as const,
      promptIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const mockLoadPrompts = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    vi.clearAllMocks();
    mockNotFound.mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    currentParamId = "prompt-1";
    currentQueryTab = "details";
    useAppStore.setState({
      prompts: [mockPrompt],
      projects: mockProjects,
      agents: mockAgents as any,
      loadPrompts: mockLoadPrompts,
    });
  });

  it("calls notFound immediately when id is 'new'", () => {
    currentParamId = "new";
    expect(() => render(<PromptDetailPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("refreshes once for unseen ID in populated store, then calls notFound when still absent", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    currentParamId = "unseen-prompt";

    render(
      <TestErrorBoundary>
        <PromptDetailPage />
      </TestErrorBoundary>,
    );

    expect(screen.getByTestId("entity-detail-skeleton")).toBeInTheDocument();
    await waitFor(() => {
      expect(mockLoadPrompts).toHaveBeenCalledTimes(1);
      expect(mockNotFound).toHaveBeenCalled();
    });
    expect(screen.getByTestId("error-boundary")).toHaveTextContent(
      "NEXT_NOT_FOUND",
    );
    consoleSpy.mockRestore();
  });

  it("refreshes again when navigating from unseen ID A to unseen ID B", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    currentParamId = "unseen-a";
    useAppStore.setState({ prompts: [] });
    mockLoadPrompts.mockImplementationOnce(async () => {
      useAppStore.setState({
        prompts: [{ ...mockPrompt, id: "unseen-a", title: "Prompt A" }],
      });
      return true;
    });

    const { rerender } = render(
      <TestErrorBoundary>
        <PromptDetailPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockLoadPrompts).toHaveBeenCalledTimes(1);
      expect(screen.getByDisplayValue("Prompt A")).toBeInTheDocument();
    });

    currentParamId = "unseen-b";
    rerender(
      <TestErrorBoundary>
        <PromptDetailPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockLoadPrompts).toHaveBeenCalledTimes(2);
      expect(mockNotFound).toHaveBeenCalled();
    });
    consoleSpy.mockRestore();
  });

  it("renders tabs correctly with Prompt Details active initially", async () => {
    render(<PromptDetailPage />);

    expect(screen.getByRole("tab", { name: /details/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^prompt$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /scope/i })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /danger zone/i }),
    ).toBeInTheDocument();

    expect(screen.getByDisplayValue("Markdown Converter")).toBeInTheDocument();
    expect(screen.getByDisplayValue("markdown-converter")).toBeInTheDocument();
  });

  it("switches tabs to Prompt Content and Scope", async () => {
    const user = userEvent.setup();
    render(<PromptDetailPage />);

    const promptTabTrigger = screen.getByRole("tab", { name: /^prompt$/i });
    await user.click(promptTabTrigger);
    expect(mockSetTab).toHaveBeenCalledWith("content");

    const scopeTabTrigger = screen.getByRole("tab", { name: /scope/i });
    await user.click(scopeTabTrigger);
    expect(mockSetTab).toHaveBeenCalledWith("scope");
  });

  it("calls updatePrompt action when saving", async () => {
    const user = userEvent.setup();
    vi.mocked(updatePrompt).mockResolvedValueOnce({
      ok: true,
      value: { ...mockPrompt, title: "Markdown Converter Updated" },
    } as any);

    render(<PromptDetailPage />);

    const titleInput = screen.getByDisplayValue("Markdown Converter");
    await user.clear(titleInput);
    await user.type(titleInput, "Markdown Converter Updated");

    const saveButtons = screen.getAllByRole("button", { name: /save changes/i });
    await user.click(saveButtons[0]);

    await waitFor(() => {
      expect(updatePrompt).toHaveBeenCalledWith(
        "prompt-1",
        expect.objectContaining({
          title: "Markdown Converter Updated",
          shortcut: "markdown-converter",
          content: "Convert text into markdown",
        }),
      );
    });

    useAppStore.setState({
      prompts: [
        {
          ...mockPrompt,
          title: "Externally Synced Title",
        },
      ],
    });
    await waitFor(() => {
      expect(
        screen.getByDisplayValue("Externally Synced Title"),
      ).toBeInTheDocument();
    });
  });

  it("opens delete confirm dialog and deletes prompt", async () => {
    const user = userEvent.setup();
    currentQueryTab = "danger";
    vi.mocked(deletePrompt).mockResolvedValueOnce({
      ok: true,
      value: undefined,
    } as any);

    render(<PromptDetailPage />);

    const deleteBtn = screen.getByRole("button", { name: /^delete$/i });
    await user.click(deleteBtn);

    const confirmBtns = screen.getAllByRole("button", { name: "Delete" });
    await user.click(confirmBtns[confirmBtns.length - 1]);

    await waitFor(() => {
      expect(deletePrompt).toHaveBeenCalledWith("prompt-1");
      expect(mockPush).toHaveBeenCalledWith("/settings/prompts");
    });
  });

  it("handles save and delete error and catch branches", async () => {
    const user = userEvent.setup();
    const { toast } = await import("sonner");

    render(<PromptDetailPage />);

    await user.type(screen.getByDisplayValue("Markdown Converter"), " updated");
    vi.mocked(updatePrompt).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "" },
    } as any);
    await user.click(screen.getAllByRole("button", { name: /save changes/i })[0]);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to save prompt");
    });

    vi.mocked(updatePrompt).mockRejectedValueOnce(new Error("Network"));
    await user.click(screen.getAllByRole("button", { name: /save changes/i })[0]);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to save prompt");
    });

    currentQueryTab = "danger";
    render(<PromptDetailPage />);

    vi.mocked(deletePrompt).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "" },
    } as any);
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    let confirmBtns = screen.getAllByRole("button", { name: "Delete" });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to delete prompt");
    });

    vi.mocked(deletePrompt).mockRejectedValueOnce(new Error("Network"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: "Delete" });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to delete prompt");
    });
  });

  it("handles null projectIds/agentIds and skips reset while form is dirty", async () => {
    const user = userEvent.setup();
    useAppStore.setState({
      prompts: [
        {
          ...mockPrompt,
          projectIds: undefined as any,
          agentIds: undefined as any,
        },
      ],
    });

    const { rerender } = render(<PromptDetailPage />);
    const titleInput = screen.getByDisplayValue("Markdown Converter");
    await user.type(titleInput, " Dirty");
    await waitFor(() => {
      expect(
        screen.getByDisplayValue("Markdown Converter Dirty"),
      ).toBeInTheDocument();
    });

    useAppStore.setState({
      prompts: [{ ...mockPrompt, title: "Should Not Clobber" }],
    });
    rerender(<PromptDetailPage />);
    expect(
      screen.getByDisplayValue("Markdown Converter Dirty"),
    ).toBeInTheDocument();
  });
});
