import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ModelSelector } from "@/components/shared/model-selector";

const mockUseUserModels = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-user-models", () => ({
  useUserModels: mockUseUserModels,
}));

describe("ModelSelector", () => {
  it("moves focus into the mobile model drawer", () => {
    vi.stubGlobal("innerWidth", 390);
    try {
      mockUseUserModels.mockReturnValue({ models: [{ id: "m1", modelId: "model", label: "Model", providerName: "Provider" }], isLoading: false });
      render(<ModelSelector value="model" onValueChange={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Select model" }));
      expect(screen.getByRole("dialog", { name: "Select model" })).toContainElement(document.activeElement);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("does not reopen the model drawer after resizing across the breakpoint", () => {
    const changes = new EventTarget();
    const mediaQuery = window.matchMedia("(max-width: 767px)");
    const matchMedia = vi.spyOn(window, "matchMedia").mockReturnValue({
      ...mediaQuery,
      addEventListener: changes.addEventListener.bind(changes),
      removeEventListener: changes.removeEventListener.bind(changes),
    });
    vi.stubGlobal("innerWidth", 390);
    mockUseUserModels.mockReturnValue({
      models: [
        { id: "m1", modelId: "model", label: "Model", providerName: "Provider" },
      ],
      isLoading: false,
    });

    try {
      render(<ModelSelector value="model" onValueChange={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Select model" }));
      expect(screen.getByRole("dialog", { name: "Select model" })).toBeVisible();

      act(() => {
        vi.stubGlobal("innerWidth", 1024);
        changes.dispatchEvent(new Event("change"));
      });
      expect(screen.getByRole("combobox", { name: "Select model" })).toBeVisible();

      act(() => {
        vi.stubGlobal("innerWidth", 390);
        changes.dispatchEvent(new Event("change"));
      });
      expect(
        screen.queryByRole("dialog", { name: "Select model" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Select model" }),
      ).toHaveAttribute("aria-expanded", "false");
    } finally {
      matchMedia.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("activates mobile footer buttons without selecting a model", async () => {
    vi.stubGlobal("innerWidth", 390);
    try {
      mockUseUserModels.mockReturnValue({ models: [{ id: "m1", modelId: "model", label: "Model", providerName: "Provider" }], isLoading: false });
      const onValueChange = vi.fn();
      const onFooterClick = vi.fn();
      const user = userEvent.setup();
      render(<ModelSelector value="model" onValueChange={onValueChange} footer={<button onClick={onFooterClick}>High</button>} />);
      await user.click(screen.getByRole("button", { name: "Select model" }));
      screen.getByRole("button", { name: "High" }).focus();
      await user.keyboard("{Enter}");
      expect(onFooterClick).toHaveBeenCalledOnce();
      expect(onValueChange).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("keeps clear button accessible for unavailable model overrides and clears value on click", () => {
    mockUseUserModels.mockReturnValue({
      models: [
        {
          id: "m1",
          modelId: "gpt-4o",
          label: "GPT-4o",
          providerName: "OpenAI",
        },
      ],
      isLoading: false,
    });
    const onValueChange = vi.fn();

    render(
      <ModelSelector
        value="deleted-model-id"
        onValueChange={onValueChange}
        allowClear
      />,
    );

    expect(screen.getByText("Unavailable (deleted-model-id)")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Clear model override" }),
    );
    expect(onValueChange).toHaveBeenCalledWith("");
  });

  it("opens the model list and selects a model when rendered outside a dialog", () => {
    mockUseUserModels.mockReturnValue({
      models: [
        {
          id: "m1",
          modelId: "gpt-4o",
          label: "GPT-4o",
          providerName: "OpenAI",
          contextWindow: 128000,
        },
        {
          id: "m2",
          modelId: "claude-3-5-sonnet",
          label: "Claude 3.5 Sonnet",
          providerName: "Anthropic",
          contextWindow: 200000,
        },
      ],
      isLoading: false,
    });
    const onValueChange = vi.fn();

    render(<ModelSelector value="gpt-4o" onValueChange={onValueChange} />);

    fireEvent.click(screen.getByRole("combobox", { name: "Select model" }));

    expect(screen.getByLabelText("Search models")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Claude 3.5 Sonnet"));
    expect(onValueChange).toHaveBeenCalledWith("claude-3-5-sonnet");
  });

  it("portals inside the nearest dialog when rendered inside a dialog", () => {
    mockUseUserModels.mockReturnValue({
      models: [
        {
          id: "m1",
          modelId: "gpt-4o",
          label: "GPT-4o",
          providerName: "OpenAI",
          contextWindow: 128000,
        },
        {
          id: "m2",
          modelId: "claude-3-5-sonnet",
          label: "Claude 3.5 Sonnet",
          providerName: "Anthropic",
          contextWindow: 200000,
        },
      ],
      isLoading: false,
    });
    const onValueChange = vi.fn();

    render(
      <div role="dialog" data-testid="dialog-container">
        <ModelSelector value="gpt-4o" onValueChange={onValueChange} />
      </div>,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Select model" }));

    const dialog = screen.getByTestId("dialog-container");
    const searchInput = screen.getByLabelText("Search models");
    expect(dialog).toContainElement(searchInput);

    fireEvent.click(screen.getByText("Claude 3.5 Sonnet"));
    expect(onValueChange).toHaveBeenCalledWith("claude-3-5-sonnet");
  });

  it("renders loading, empty, and custom placeholder trigger states", () => {
    mockUseUserModels.mockReturnValue({ models: [], isLoading: true });
    const { rerender } = render(
      <ModelSelector value="" onValueChange={vi.fn()} />,
    );
    expect(screen.getByText("Loading models...")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Select model" })).toBeDisabled();

    mockUseUserModels.mockReturnValue({ models: [], isLoading: false });
    rerender(<ModelSelector value="" onValueChange={vi.fn()} />);
    expect(screen.getByText("No models configured")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Select model" })).toBeDisabled();

    mockUseUserModels.mockReturnValue({
      models: [
        {
          id: "m1",
          modelId: "gpt-4o",
          label: "GPT-4o",
          providerName: "OpenAI",
        },
      ],
      isLoading: false,
    });
    rerender(
      <ModelSelector
        value=""
        onValueChange={vi.fn()}
        allowClear
        placeholder="Choose a model"
      />,
    );
    expect(screen.getByText("Choose a model")).toBeInTheDocument();
  });
});
