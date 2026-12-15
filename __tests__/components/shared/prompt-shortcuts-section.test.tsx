import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/components/chat/prompt-picker", () => ({
  PromptPicker: (props: {
    prompts: Array<{ id: string; title: string }>;
    onTogglePrompt: (p: { id: string }) => void;
    onSelectAll: (p: Array<{ id: string }>) => void;
    onClearAll: () => void;
  }) => (
    <div>
      {props.prompts.map((p) => (
        <button key={p.id} type="button" onClick={() => props.onTogglePrompt(p)}>
          {p.title}
        </button>
      ))}
      <button type="button" onClick={() => props.onSelectAll(props.prompts)}>
        pick-all
      </button>
      <button type="button" onClick={props.onClearAll}>
        pick-none
      </button>
    </div>
  ),
}));

import { PromptShortcutsSection } from "@/components/shared/prompt-shortcuts-section";
import { useAppStore } from "@/lib/store/use-app-store";

const base = { userId: "u1", content: "c", createdAt: new Date(), updatedAt: new Date() };
const prompts = [
  { ...base, id: "g1", title: "Global One", shortcut: "g1", projectIds: [], agentIds: [] },
  { ...base, id: "pr1", title: "Project One", shortcut: "p1", projectIds: ["proj-1"], agentIds: [] },
  { ...base, id: "ag1", title: "Agent One", shortcut: "a1", projectIds: [], agentIds: ["agent-1"] },
];

describe("PromptShortcutsSection", () => {
  beforeEach(() => {
    useAppStore.setState({ prompts: prompts as never, projects: [], agents: [] });
  });

  it("renders agent copy, agent-owned shortcuts, and a new-shortcut link", () => {
    render(<PromptShortcutsSection kind="agent" ownerId="agent-1" />);
    expect(screen.getByText("Agent Shortcuts")).toBeInTheDocument();
    expect(screen.getByText("Agent One")).toBeInTheDocument();
    expect(screen.queryByText("Project One")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /new shortcut/i })).toHaveAttribute(
      "href",
      expect.stringContaining("?agentId=agent-1"),
    );
  });

  it("renders project copy and project-owned shortcuts", () => {
    render(<PromptShortcutsSection kind="project" ownerId="proj-1" />);
    expect(screen.getByText("Project Shortcuts")).toBeInTheDocument();
    expect(screen.getByText("Project One")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /new shortcut/i })).toHaveAttribute(
      "href",
      expect.stringContaining("?projectId=proj-1"),
    );
  });

  it("shows the empty state when the owner has no shortcuts", () => {
    render(<PromptShortcutsSection kind="agent" ownerId="agent-2" />);
    expect(screen.getByText("No agent-specific shortcuts yet.")).toBeInTheDocument();
  });

  it("hides the shortcut list without an owner id or when disabled", () => {
    const { rerender } = render(<PromptShortcutsSection kind="agent" />);
    expect(screen.queryByText("Agent Shortcuts")).not.toBeInTheDocument();
    rerender(<PromptShortcutsSection kind="agent" ownerId="agent-1" disabled />);
    expect(screen.queryByText("Agent Shortcuts")).not.toBeInTheDocument();
  });

  it("omits mode controls without onPromptModeChange and emits mode changes", async () => {
    const user = userEvent.setup();
    const onPromptModeChange = vi.fn();
    const { rerender } = render(<PromptShortcutsSection kind="agent" />);
    expect(screen.queryByText("Global Prompt Shortcuts")).not.toBeInTheDocument();

    rerender(<PromptShortcutsSection kind="agent" onPromptModeChange={onPromptModeChange} />);
    await user.click(screen.getByText("Agent Prompts Only"));
    expect(onPromptModeChange).toHaveBeenCalledWith("none");
  });

  it("shows the project picker heading, but no heading for agents, in specific mode", () => {
    const common = { promptMode: "specific" as const, onPromptModeChange: vi.fn() };
    const { rerender } = render(<PromptShortcutsSection kind="project" {...common} />);
    expect(screen.getByText("Select Allowed Global Prompts")).toBeInTheDocument();
    expect(screen.getByText("Global One")).toBeInTheDocument();

    rerender(<PromptShortcutsSection kind="agent" {...common} />);
    expect(screen.queryByText("Select Allowed Global Prompts")).not.toBeInTheDocument();
    expect(screen.getByText("Global One")).toBeInTheDocument();
  });

  it("forwards picker toggle, select-all and clear-all", async () => {
    const user = userEvent.setup();
    const onTogglePromptId = vi.fn();
    const onSelectPromptIds = vi.fn();
    render(
      <PromptShortcutsSection
        kind="agent"
        promptMode="specific"
        onPromptModeChange={vi.fn()}
        selectedPromptIds={new Set(["g1"])}
        onTogglePromptId={onTogglePromptId}
        onSelectPromptIds={onSelectPromptIds}
      />,
    );
    await user.click(screen.getByText("Global One"));
    expect(onTogglePromptId).toHaveBeenCalledWith("g1");
    await user.click(screen.getByRole("button", { name: /pick-all/i }));
    expect(onSelectPromptIds).toHaveBeenCalledWith(new Set(["g1"]));
    await user.click(screen.getByRole("button", { name: /pick-none/i }));
    expect(onSelectPromptIds).toHaveBeenLastCalledWith(new Set());
  });
});
