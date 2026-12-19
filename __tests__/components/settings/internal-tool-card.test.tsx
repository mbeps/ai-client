import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InternalToolCard } from "@/components/settings/internal-tool-card";

describe("InternalToolCard", () => {
  it("renders display name, technical name, description, and permission control", () => {
    render(
      <InternalToolCard
        name="search_knowledge_base"
        displayName="Search Knowledge Base"
        description="Searches attached knowledge bases."
        category="Knowledge"
        approvalMode="auto"
        defaultApproval="auto"
      />,
    );

    expect(screen.getByText("Search Knowledge Base")).toBeInTheDocument();
    expect(screen.getByText("search_knowledge_base")).toBeInTheDocument();
    expect(
      screen.getByText("Searches attached knowledge bases."),
    ).toBeInTheDocument();
    expect(screen.getByText("Auto-approved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /reset/i })).toBeNull();
  });

  it("shows all supported canvas types on the artifact tool", () => {
    render(<InternalToolCard name="manage_artifact" description="Canvas" />);
    expect(screen.getByText("Canvas types:")).toBeInTheDocument();
    for (const type of ["markdown", "spreadsheet", "html", "mermaid", "ui"]) {
      expect(screen.getByText(type)).toBeInTheDocument();
    }
  });

  it.each([
    ["inspect_workspace", ["list", "get"]],
    ["manage_skill", ["create", "update", "write_file", "delete_file"]],
    ["manage_project", ["create", "update", "dynamic", "specific", "all"]],
    ["manage_agent", ["create", "update", "dynamic", "specific", "all"]],
    ["manage_prompt", ["create", "update"]],
    ["manage_workflow", ["create", "update", "dynamic", "specific"]],
  ])("shows supported choices for %s", (name, values) => {
    render(<InternalToolCard name={name} description="Tool" />);
    for (const value of values) expect(screen.getAllByText(value).length).toBeGreaterThan(0);
  });

  it("falls back to technical name when displayName is omitted", () => {
    render(
      <InternalToolCard
        name="custom_tool"
        description="Custom tool description."
        availability="Always available."
      />,
    );

    expect(screen.getAllByText("custom_tool")).toHaveLength(2);
    expect(screen.getByText("Auto-approved")).toBeInTheDocument();
  });

  it("renders Requires approval when approvalMode is ask and calls onToggleApproval on click", () => {
    const onToggleApproval = vi.fn();

    render(
      <InternalToolCard
        name="create_skill"
        displayName="Create Skill"
        description="Creates a new skill."
        availability="Always registered for tool-calling models."
        category="Skills"
        approvalMode="ask"
        defaultApproval="ask"
        onToggleApproval={onToggleApproval}
      />,
    );

    const askRadio = screen.getByRole("radio", {
      name: /Require approval for Create Skill/i,
    });
    const autoRadio = screen.getByRole("radio", {
      name: /Auto-approve Create Skill/i,
    });
    const blockRadio = screen.getByRole("radio", {
      name: /Block Create Skill/i,
    });

    expect(askRadio).toHaveTextContent("Requires approval");
    expect(askRadio).toHaveAttribute("aria-checked", "true");
    expect(autoRadio).toHaveAttribute("aria-checked", "false");
    expect(blockRadio).toHaveAttribute("aria-checked", "false");

    // Clicking already-selected option is a no-op
    fireEvent.click(askRadio);
    expect(onToggleApproval).not.toHaveBeenCalled();

    fireEvent.click(autoRadio);
    expect(onToggleApproval).toHaveBeenCalledWith("create_skill", "auto");
  });

  it("switches from auto to ask or block when clicked", () => {
    const onToggleApproval = vi.fn();

    render(
      <InternalToolCard
        name="save_memory"
        displayName="Save Memory"
        description="Saves long-term memory."
        availability="Registered when selected."
        approvalMode="auto"
        defaultApproval="auto"
        onToggleApproval={onToggleApproval}
      />,
    );

    const autoRadio = screen.getByRole("radio", {
      name: /Auto-approve Save Memory/i,
    });
    const askRadio = screen.getByRole("radio", {
      name: /Require approval for Save Memory/i,
    });
    const blockRadio = screen.getByRole("radio", {
      name: /Block Save Memory/i,
    });
    expect(autoRadio).toHaveAttribute("aria-checked", "true");

    fireEvent.click(askRadio);
    expect(onToggleApproval).toHaveBeenCalledWith("save_memory", "ask");

    fireEvent.click(blockRadio);
    expect(onToggleApproval).toHaveBeenCalledWith("save_memory", "block");
  });

  it("renders Blocked when approvalMode is block", () => {
    render(
      <InternalToolCard
        name="save_memory"
        displayName="Save Memory"
        description="Saves memory."
        availability="Registered when selected."
        approvalMode="block"
        defaultApproval="auto"
      />,
    );

    const blockRadio = screen.getByRole("radio", {
      name: /Block Save Memory/i,
    });
    expect(blockRadio).toHaveAttribute("aria-checked", "true");
    expect(blockRadio).toHaveTextContent("Blocked");
    expect(screen.getByText("Default: Auto")).toBeInTheDocument();
  });

  it("hides Requires approval radio and shows helper note when isPromptOnly is true", () => {
    const onToggleApproval = vi.fn();

    render(
      <InternalToolCard
        name="interactive_ui"
        displayName="Interactive UI"
        description="Enables inline interactive UI."
        approvalMode="auto"
        defaultApproval="auto"
        isPromptOnly
        onToggleApproval={onToggleApproval}
      />,
    );

    expect(
      screen.queryByRole("radio", { name: /Require approval/i }),
    ).toBeNull();
    expect(screen.getByText(/Prompt-only/i)).toBeInTheDocument();

    const autoRadio = screen.getByRole("radio", {
      name: /Auto-approve Interactive UI/i,
    });
    fireEvent.keyDown(autoRadio, { key: "ArrowRight" });
    expect(onToggleApproval).toHaveBeenCalledWith("interactive_ui", "block");
  });

  it("shows Default label and Reset button when overridden, and resets to default on click", () => {
    const onToggleApproval = vi.fn();

    render(
      <InternalToolCard
        name="create_skill"
        displayName="Create Skill"
        description="Creates a new skill."
        availability="Always registered."
        approvalMode="auto"
        defaultApproval="ask"
        onToggleApproval={onToggleApproval}
      />,
    );

    expect(screen.getByText("Default: Ask")).toBeInTheDocument();
    const resetBtn = screen.getByRole("button", { name: /reset/i });
    fireEvent.click(resetBtn);
    expect(onToggleApproval).toHaveBeenCalledWith("create_skill", "ask");
  });

  it("shows Default: Auto when defaultApproval is auto and overridden to ask", () => {
    const onToggleApproval = vi.fn();

    render(
      <InternalToolCard
        name="save_memory"
        displayName="Save Memory"
        description="Saves memory."
        availability="Registered when selected."
        approvalMode="ask"
        defaultApproval="auto"
        onToggleApproval={onToggleApproval}
      />,
    );

    expect(screen.getByText("Default: Auto")).toBeInTheDocument();
  });

  it("disables toggle and reset buttons when disabled is true", () => {
    const onToggleApproval = vi.fn();

    render(
      <InternalToolCard
        name="create_skill"
        displayName="Create Skill"
        description="Creates a new skill."
        availability="Always registered."
        approvalMode="auto"
        defaultApproval="ask"
        onToggleApproval={onToggleApproval}
        disabled
      />,
    );

    expect(
      screen.getByRole("radio", { name: /Auto-approve Create Skill/i }),
    ).toBeDisabled();
    expect(
      screen.getByRole("radio", { name: /Require approval for Create Skill/i }),
    ).toBeDisabled();
    expect(
      screen.getByRole("radio", { name: /Block Create Skill/i }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: /reset/i })).toBeDisabled();
  });

  it("uses roving tabIndex and arrow keys with wrapping for radio-group keyboard navigation", () => {
    const onToggleApproval = vi.fn();

    render(
      <InternalToolCard
        name="create_skill"
        displayName="Create Skill"
        description="Creates a new skill."
        availability="Always registered."
        approvalMode="auto"
        defaultApproval="ask"
        onToggleApproval={onToggleApproval}
      />,
    );

    const autoRadio = screen.getByRole("radio", {
      name: /Auto-approve Create Skill/i,
    });
    const askRadio = screen.getByRole("radio", {
      name: /Require approval for Create Skill/i,
    });
    const blockRadio = screen.getByRole("radio", {
      name: /Block Create Skill/i,
    });

    // Only the checked option is in the tab order
    expect(autoRadio).toHaveAttribute("tabindex", "0");
    expect(askRadio).toHaveAttribute("tabindex", "-1");
    expect(blockRadio).toHaveAttribute("tabindex", "-1");

    // ArrowRight moves focus and selects next option (auto -> ask)
    autoRadio.focus();
    fireEvent.keyDown(autoRadio, { key: "ArrowRight" });
    expect(askRadio).toHaveFocus();
    expect(onToggleApproval).toHaveBeenCalledWith("create_skill", "ask");

    // ArrowDown moves to block (ask -> block)
    fireEvent.keyDown(askRadio, { key: "ArrowDown" });
    expect(blockRadio).toHaveFocus();
    expect(onToggleApproval).toHaveBeenCalledWith("create_skill", "block");

    // ArrowRight wraps from block -> auto (already effectiveApproval="auto", so focus moves without redundant toggle)
    onToggleApproval.mockClear();
    fireEvent.keyDown(blockRadio, { key: "ArrowRight" });
    expect(autoRadio).toHaveFocus();
    expect(onToggleApproval).not.toHaveBeenCalled();

    // ArrowLeft wraps from auto -> block
    fireEvent.keyDown(autoRadio, { key: "ArrowLeft" });
    expect(blockRadio).toHaveFocus();
    expect(onToggleApproval).toHaveBeenCalledWith("create_skill", "block");

    // ArrowUp moves block -> ask
    fireEvent.keyDown(blockRadio, { key: "ArrowUp" });
    expect(askRadio).toHaveFocus();
    expect(onToggleApproval).toHaveBeenCalledWith("create_skill", "ask");

    // Unrelated keys do nothing
    onToggleApproval.mockClear();
    fireEvent.keyDown(askRadio, { key: "Tab" });
    expect(onToggleApproval).not.toHaveBeenCalled();
  });
});
