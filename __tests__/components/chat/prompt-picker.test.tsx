import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  PromptPicker,
  PromptPickerDialog,
} from "@/components/chat/prompt-picker";
import type { MentionPromptItem } from "@/types/hooks/chat/use-mention-commands";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { Prompt } from "@/types/prompt/prompt";

// Mock env
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

const mockPrompts: Prompt[] = [
  {
    id: "p1",
    title: "Summarise Text",
    shortcut: "summarise",
    content: "Summarise the following input",
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "p2",
    title: "Fix Grammar",
    shortcut: "grammar",
    content: "Correct any grammatical errors",
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

const mockMcpPrompts: DiscoveredPrompt[] = [
  {
    name: "analyze-repo",
    description: "Analyze GitHub repository structure",
    arguments: [],
    serverId: "srv-1",
    serverName: "GitHub MCP",
  },
];

describe("PromptPicker", () => {
  it("shows no results for an unmatched search and allows a group to collapse again", () => {
    render(<PromptPicker prompts={mockPrompts} />);
    const section = screen.getByRole("button", { name: /Internal Prompts/ });
    fireEvent.click(section);
    expect(screen.getByText("Fix Grammar")).toBeInTheDocument();
    fireEvent.click(section);
    expect(screen.queryByText("Fix Grammar")).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Search prompts..."), { target: { value: "missing" } });
    expect(screen.getByText('No prompts found matching "missing"')).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select All" })).toBeDisabled();
  });

  it("handles an empty default picker and singular unselected counts", () => {
    const { rerender } = render(<PromptPicker maxHeight="" />);
    expect(screen.getByText("No prompts found.")).toBeInTheDocument();
    rerender(<PromptPicker prompts={[mockPrompts[0]]} maxHeight="" />);
    expect(screen.getByText("1 prompt available")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select All" }));
    expect(screen.getByText("1 prompt available")).toBeInTheDocument();
  });

  it.each([
    [new Set(["p1"]), "Select All", ["p2"]],
    [new Set(["p1", "p2"]), "Deselect All", ["p1", "p2"]],
  ] as const)("supports individual callbacks when bulk callbacks are absent (%s)", (ids, label, changed) => {
    const onTogglePrompt = vi.fn();
    render(<PromptPicker prompts={mockPrompts} selectedPromptIds={ids} onTogglePrompt={onTogglePrompt} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onTogglePrompt.mock.calls.map(([item]) => item.id)).toEqual(changed);
  });

  it("renders both custom and MCP prompts in accordions", () => {
    render(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set()}
        onTogglePrompt={vi.fn()}
      />,
    );

    expect(screen.getByText("Internal Prompts")).toBeDefined();
    expect(screen.getByText("GitHub MCP")).toBeDefined();

    // Expand Internal Prompts
    fireEvent.click(screen.getByText("Internal Prompts"));
    expect(screen.getByText("Summarise Text")).toBeDefined();
    expect(screen.getByText("/summarise")).toBeDefined();
    expect(screen.getByText("Fix Grammar")).toBeDefined();
    expect(screen.getByText("/grammar")).toBeDefined();

    // Expand GitHub MCP
    fireEvent.click(screen.getByText("GitHub MCP"));
    expect(screen.getByText("analyze-repo")).toBeDefined();
  });

  it("filters prompts by search keyword", () => {
    render(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set()}
        onTogglePrompt={vi.fn()}
      />,
    );

    const searchInput = screen.getByPlaceholderText("Search prompts...");
    fireEvent.change(searchInput, { target: { value: "grammar" } });

    expect(screen.queryByText("Summarise Text")).toBeNull();
    expect(screen.getByText("Fix Grammar")).toBeDefined();
    expect(screen.queryByText("analyze-repo")).toBeNull();
  });

  it("calls onTogglePrompt when a prompt is clicked", () => {
    const handleToggle = vi.fn();
    render(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set()}
        onTogglePrompt={handleToggle}
      />,
    );

    fireEvent.click(screen.getByText("Internal Prompts"));
    fireEvent.click(screen.getByText("Summarise Text"));
    expect(handleToggle).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "p1",
        title: "Summarise Text",
        shortcut: "summarise",
        isMcp: false,
      }),
    );
  });

  it("calls onTogglePrompt when selected prompt is clicked to deselect", () => {
    const handleToggle = vi.fn();
    render(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set(["p1"])}
        onTogglePrompt={handleToggle}
      />,
    );

    fireEvent.click(screen.getByText("Summarise Text"));
    expect(handleToggle).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "p1",
      }),
    );
  });

  it("selects a prompt from section when section checkbox is clicked", () => {
    const handleToggle = vi.fn();
    render(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set()}
        onTogglePrompt={handleToggle}
      />,
    );

    const sectionCheckbox = screen.getByLabelText(
      "Select all from Internal Prompts",
    );
    fireEvent.click(sectionCheckbox);
    expect(handleToggle).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "p1",
        title: "Summarise Text",
      }),
    );
  });

  it("deselects prompt when section checkbox is clicked and section prompt was selected", () => {
    const handleToggle = vi.fn();
    render(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set(["p1", "p2"])}
        onTogglePrompt={handleToggle}
      />,
    );

    const sectionCheckbox = screen.getByLabelText(
      "Select all from Internal Prompts",
    );
    fireEvent.click(sectionCheckbox);
    expect(handleToggle).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "p1",
      }),
    );
  });

  it("preserves off-filter selections on filtered Select All and Deselect All", () => {
    const onSelectAll = vi.fn();
    const onClearAll = vi.fn();

    const { rerender } = render(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set(["p1"])}
        onSelectAll={onSelectAll}
        onClearAll={onClearAll}
      />,
    );

    const searchInput = screen.getByPlaceholderText("Search prompts...");
    fireEvent.change(searchInput, { target: { value: "grammar" } });

    fireEvent.click(screen.getByRole("button", { name: /Select All/i }));
    expect(onSelectAll).toHaveBeenCalledTimes(1);
    const selectArg = onSelectAll.mock.calls[0][0] as MentionPromptItem[];
    expect(selectArg.map((i) => i.id).sort()).toEqual(["p1", "p2"]);
    expect(onClearAll).not.toHaveBeenCalled();

    onSelectAll.mockClear();
    rerender(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set(["p1", "p2"])}
        onSelectAll={onSelectAll}
        onClearAll={onClearAll}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Deselect All/i }));
    expect(onSelectAll).toHaveBeenCalledTimes(1);
    const deselectArg = onSelectAll.mock.calls[0][0] as MentionPromptItem[];
    expect(deselectArg.map((i) => i.id)).toEqual(["p1"]);
    expect(onClearAll).not.toHaveBeenCalled();
  });

  it("calls onClearAll on Deselect All when no off-filter selections exist", () => {
    const onSelectAll = vi.fn();
    const onClearAll = vi.fn();

    render(
      <PromptPicker
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set(["p2"])}
        onSelectAll={onSelectAll}
        onClearAll={onClearAll}
      />,
    );

    const searchInput = screen.getByPlaceholderText("Search prompts...");
    fireEvent.change(searchInput, { target: { value: "grammar" } });

    fireEvent.click(screen.getByRole("button", { name: /Deselect All/i }));
    expect(onClearAll).toHaveBeenCalledTimes(1);
    expect(onSelectAll).not.toHaveBeenCalled();
  });
});

describe("PromptPickerDialog", () => {
  it("uses its default trigger and clears selections through the dialog footer", () => {
    const onClearAll = vi.fn();
    render(<PromptPickerDialog prompts={mockPrompts} selectedPromptIds={new Set(["p1"])} onClearAll={onClearAll} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Prompt" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear", exact: true }));
    expect(onClearAll).toHaveBeenCalledOnce();
  });

  it("renders empty state when there are no prompts", () => {
    render(
      <PromptPickerDialog
        prompts={[]}
        mcpPrompts={[]}
        selectedPromptIds={new Set()}
        onTogglePrompt={vi.fn()}
        trigger={<button>Open Dialog</button>}
      />,
    );

    fireEvent.click(screen.getByText("Open Dialog"));
    expect(screen.getByText("No prompts configured yet.")).toBeDefined();
    expect(screen.getByText("Create a prompt in Settings")).toBeDefined();
  });

  it("renders prompt list and selection count in dialog", () => {
    render(
      <PromptPickerDialog
        prompts={mockPrompts}
        mcpPrompts={mockMcpPrompts}
        selectedPromptIds={new Set(["p1"])}
        onTogglePrompt={vi.fn()}
        trigger={<button>Open Dialog</button>}
      />,
    );

    fireEvent.click(screen.getByText("Open Dialog"));
    expect(screen.getByText("Select Prompt")).toBeDefined();
    expect(screen.getByText("Summarise Text")).toBeDefined();
    expect(screen.getByText("Manage Prompts")).toBeDefined();
    expect(
      screen.getByText((_content, element) => {
        return element?.textContent === "1/3 selected prompts";
      }),
    ).toBeDefined();
  });
});

describe("Prompt group keyboard and bulk actions", () => {
  it("toggles a card with keyboard or checkbox without invoking the parent twice", () => {
    const onTogglePrompt = vi.fn();
    render(<PromptPicker
      prompts={[{ ...mockPrompts[0], shortcut: "/trim", description: "Summary instructions" }]}
      defaultExpanded
      onTogglePrompt={onTogglePrompt}
    />);
    const card = screen.getByRole("button", { name: /Summarise Text/ });
    const inner = card.querySelector('[role="checkbox"]')!;
    fireEvent.keyDown(card, { key: "Tab" });
    fireEvent.keyDown(inner, { key: "Enter" });
    expect(onTogglePrompt).not.toHaveBeenCalled();
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    fireEvent.click(inner);
    expect(onTogglePrompt).toHaveBeenCalledTimes(3);
    expect(screen.getByText("/trim")).toBeInTheDocument();
    expect(screen.getByText("Summary instructions")).toBeInTheDocument();
  });
});
