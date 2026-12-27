import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  ToolTraceResultPanel,
  ToolTraceStep,
  ToolTraceTitle,
} from "@/components/chat/message/tool-trace-step";

describe("ToolTraceTitle", () => {
  it("renders simple tool name when isMcp is false for non-internal tools", () => {
    render(<ToolTraceTitle isMcp={false} toolName="web_search" />);
    expect(screen.getByText("web_search")).toBeDefined();
  });

  it("renders human-readable bold title for internal tools", () => {
    render(
      <ToolTraceTitle isMcp={false} toolName="search_knowledge_base" />,
    );
    const element = screen.getByText("Search Knowledge Base");
    expect(element).toBeDefined();
    expect(element.className).toContain("font-semibold");
    expect(element.className).toContain("text-foreground/90");
  });

  it("renders human-readable bold title for internal tools even if serverName is System or Internal", () => {
    render(
      <ToolTraceTitle
        isMcp={true}
        serverName="System"
        toolName="search_knowledge_base"
      />,
    );
    const element = screen.getByText("Search Knowledge Base");
    expect(element).toBeDefined();
    expect(element.className).toContain("font-semibold");
  });

  it("renders server name and tool name when isMcp is true and serverName exists", () => {
    render(
      <ToolTraceTitle
        isMcp={true}
        serverName="github"
        toolName="list_issues"
      />,
    );
    expect(screen.getByText("github")).toBeDefined();
    expect(screen.getByText("list_issues")).toBeDefined();
  });

  it("renders fallback tool name when isMcp is true but serverName is missing", () => {
    render(<ToolTraceTitle isMcp={true} toolName="list_issues" />);
    expect(screen.getByText("list_issues")).toBeDefined();
  });
});

describe("ToolTraceResultPanel", () => {
  it("renders string result directly", () => {
    render(
      <ToolTraceResultPanel isError={false} result="Operation completed" />,
    );
    expect(screen.getByText("Operation completed")).toBeDefined();
  });

  it("renders json stringified result for objects", () => {
    render(
      <ToolTraceResultPanel
        isError={false}
        result={{ status: "ok", count: 42 }}
      />,
    );
    expect(screen.getByText(/"count": 42/)).toBeDefined();
  });

  it("renders error styling when isError is true", () => {
    const { container } = render(
      <ToolTraceResultPanel isError={true} result="Fatal error" />,
    );
    expect(container.querySelector(".bg-destructive\\/5")).not.toBeNull();
  });
});

describe("ToolTraceStep", () => {
  it("shows readable built-in arguments with the raw payload available", () => {
    render(<ToolTraceStep toolCallId="tc" toolName="search_knowledge_base" isMcp={false} args={{ search_query: "project notes", limit: 3 }} state="running" />);
    fireEvent.click(screen.getByText("Search Knowledge Base"));
    expect(screen.getByText("search query")).toBeDefined();
    expect(screen.getByText("project notes")).toBeDefined();
    expect(screen.getByText("Arguments").closest("details")?.open).toBe(false);
  });

  it("shows the canvas type on the tool call", () => {
    render(<ToolTraceStep toolCallId="canvas" toolName="manage_artifact" isMcp={false} args={{ type: "spreadsheet" }} state="running" />);
    expect(screen.getByText("· spreadsheet")).toBeDefined();
  });

  it.each([
    ["load_skill", { skillName: "writing-code" }, "writing-code"],
    ["get_file_url", { fileName: "report.pdf" }, "report.pdf"],
    ["app_help", { topic: "workflows" }, "workflows"],
    ["inspect_workspace", { action: "list", resource: "projects" }, "list projects"],
    ["manage_project", { action: "create", name: "Website" }, "create Website"],
    ["manage_agent", { action: "update", name: "Helper" }, "update Helper"],
    ["manage_prompt", { action: "create", title: "Draft" }, "create Draft"],
    ["manage_workflow", { action: "create", name: "Review" }, "create Review"],
    ["manage_skill", { action: "update", skillName: "writing-code" }, "update writing-code"],
  ])("shows a concise detail for %s", (toolName, args, detail) => {
    render(<ToolTraceStep toolCallId="tc" toolName={toolName} isMcp={false} args={args} state="running" />);
    expect(screen.getByText(`· ${detail}`)).toBeDefined();
  });

  it("does not show details for an external tool with the same name", () => {
    render(<ToolTraceStep toolCallId="tc" toolName="load_skill" serverName="external" isMcp args={{ skillName: "private" }} state="running" />);
    expect(screen.queryByText("· private")).toBeNull();
  });

  it("omits the detail for missing or invalid values", () => {
    render(<ToolTraceStep toolCallId="tc" toolName="load_skill" isMcp={false} args={{ skillName: 42 }} state="running" />);
    expect(screen.queryByText(/^·/)).toBeNull();
  });

  it("renders running state", () => {
    render(
      <ToolTraceStep
        toolCallId="tc-1"
        toolName="calculate"
        isMcp={false}
        args={{ a: 1, b: 2 }}
        state="running"
      />,
    );

    expect(screen.getByText("calculate")).toBeDefined();
    expect(screen.getByText("Running...")).toBeDefined();
  });

  it("renders error state with failed description and details when expanded", () => {
    render(
      <ToolTraceStep
        toolCallId="tc-2"
        toolName="calculate"
        isMcp={false}
        args={{ a: 1 }}
        result={{ error: "Division by zero" }}
        state="error"
      />,
    );

    expect(screen.getByText("Failed")).toBeDefined();

    // Expand accordion
    fireEvent.click(screen.getByText("calculate"));
    expect(screen.getByText("Result")).toBeDefined();
    expect(screen.getByText(/"Division by zero"/)).toBeDefined();
  });

  it("renders denied state with Denied description instead of Failed (C4-02)", () => {
    render(
      <ToolTraceStep
        toolCallId="tc-denied"
        toolName="app_help"
        isMcp={false}
        args={{ topic: "tools" }}
        result={{ denied: true, error: "Denied by user" }}
        state="denied"
      />,
    );

    expect(screen.getByText("Denied")).toBeDefined();
    expect(screen.queryByText("Failed")).toBeNull();
  });

  it("renders done state with success description and details when expanded", () => {
    render(
      <ToolTraceStep
        toolCallId="tc-3"
        toolName="calculate"
        serverName="math-server"
        isMcp={true}
        args={{ a: 5, b: 5 }}
        result={{ sum: 10 }}
        state="done"
      />,
    );

    expect(screen.getByText("math-server")).toBeDefined();
    expect(screen.getByText("calculate")).toBeDefined();
    expect(screen.getByText("Success")).toBeDefined();

    // Expand accordion
    fireEvent.click(screen.getByText("calculate"));
    expect(screen.getByText("Result")).toBeDefined();
    expect(screen.getByText(/"sum": 10/)).toBeDefined();
  });
});
