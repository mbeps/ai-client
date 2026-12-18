import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { discoverMcpServerTools } from "@/actions/mcp/discover-mcp-server-tools";
import { ToolPickerList } from "@/components/chat/tool-picker-list";
import { ToolPickerDialog } from "@/components/chat/tool-picker/tool-picker-dialog";
import { PICKER_INTERNAL_TOOLS } from "@/config/tools";
import type { McpServer } from "@/types/mcp/mcp-server";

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

vi.mock("@/actions/mcp/discover-mcp-server-tools", () => ({
  discoverMcpServerTools: vi
    .fn()
    .mockResolvedValue({ ok: true, value: { tools: [], resources: [], prompts: [] } }),
}));

const mockServers: McpServer[] = [
  {
    id: "srv-1",
    userId: "u1",
    name: "Excel MCP",
    url: "https://example.com/mcp",
    isPublic: false,
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

describe("ToolPickerList", () => {
  const basicProps = () => ({
    servers: mockServers,
    selectedTools: new Set<string>(),
    onToggleTool: vi.fn(),
    onBulkSelect: vi.fn(),
  });

  it("renders discovered tools, selects individual tools, and filters by name and description", async () => {
    const props = basicProps();
    vi.mocked(discoverMcpServerTools).mockResolvedValueOnce({ ok: true, value: {
      tools: [{ name: "read_calendar", description: "Look up appointments" }, { name: "list_tasks" }],
      resources: [], prompts: [],
    } });
    const { rerender } = render(<ToolPickerList {...props} maxHeight="280px" />);
    const server = screen.getByRole("button", { name: /Excel MCP/ });
    fireEvent.click(server);
    const readTool = await screen.findByText("read_calendar");
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[checkboxes.length - 2]);
    expect(props.onToggleTool).toHaveBeenCalledWith("srv-1", "read_calendar");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all Excel MCP tools" }));
    expect(props.onBulkSelect).toHaveBeenCalledWith("srv-1", ["read_calendar", "list_tasks"], true);
    const excluded = PICKER_INTERNAL_TOOLS.map(({ id }) => id);
    rerender(<ToolPickerList {...props} selectedTools={new Set(["srv-1:tool:read_calendar", "srv-1:tool:list_tasks"])} excludedInternalToolIds={excluded} />);
    expect(screen.queryByText("Internal Tools")).not.toBeInTheDocument();
    expect(screen.getByText("2/2 selected tools")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all Excel MCP tools" }));
    expect(props.onBulkSelect).toHaveBeenLastCalledWith("srv-1", ["read_calendar", "list_tasks"], false);
    fireEvent.click(server);
    expect(readTool).not.toBeInTheDocument();
    const search = screen.getByPlaceholderText(/Search tools/);
    fireEvent.change(search, { target: { value: "appointments" } });
    expect(screen.getByText("read_calendar")).toBeInTheDocument();
    expect(screen.queryByText("list_tasks")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "list_tasks" } });
    expect(screen.getByText("list_tasks")).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "missing" } });
    expect(screen.getByText('No tools found matching "missing"')).toBeInTheDocument();
  });

  it.each([
    [{ ok: false, error: { message: "Permission refused" } }, "Permission refused", false],
    [{ ok: false, error: { message: "" } }, "Failed to load", false],
    [new Error("Network disconnected"), "Network disconnected", true],
    ["network disconnected", "Failed to load", true],
  ])("can retry an unsuccessful discovery (%j)", async (response, message, rejected) => {
    const pending = Promise.withResolvers<any>();
    vi.mocked(discoverMcpServerTools).mockReturnValueOnce(pending.promise);
    render(<ToolPickerList {...basicProps()} />);
    fireEvent.click(screen.getByRole("button", { name: /Excel MCP/ }));
    expect(screen.getByText("Discovering tools...")).toBeInTheDocument();
    await act(async () => {
      if (rejected) pending.reject(response);
      else pending.resolve(response);
    });
    expect(screen.getByText(message)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No tools available")).toBeInTheDocument();
  });

  it.each([true, false])("ignores discovery results after the picker closes (success=%s)", async (success) => {
    const pending = Promise.withResolvers<any>();
    vi.mocked(discoverMcpServerTools).mockReturnValueOnce(pending.promise);
    const { unmount } = render(<ToolPickerList {...basicProps()} />);
    unmount();
    await act(async () => {
      if (success) pending.resolve({ ok: true, value: { tools: [] } });
      else pending.reject(new Error("Disconnected"));
    });
    expect(screen.queryByText("Excel MCP")).not.toBeInTheDocument();
  });

  it("shows the singular count and excludes hidden built-in tools from bulk selection", () => {
    const tool = PICKER_INTERNAL_TOOLS[0];
    const omitted = PICKER_INTERNAL_TOOLS.slice(1).map(({ id }) => id);
    const props = { ...basicProps(), servers: [], excludedInternalToolIds: omitted };
    const { rerender } = render(<ToolPickerList {...props} />);
    expect(screen.getByText("1 tool available")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Internal Tools" }));
    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    expect(props.onToggleTool).toHaveBeenCalledWith("internal", tool.toolName);
    rerender(<ToolPickerList {...props} selectedTools={new Set([tool.id])} />);
    expect(screen.getByText("1/1 selected tool")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Deselect All" }));
    expect(props.onBulkSelect).toHaveBeenCalledExactlyOnceWith("internal", [tool.toolName], false);
  });

  it("cannot bulk select if all internal tools are excluded and there are no connectors", () => {
    render(<ToolPickerList
      {...basicProps()}
      servers={undefined}
      excludedInternalToolIds={PICKER_INTERNAL_TOOLS.map(({ id }) => id)}
    />);
    expect(screen.getByRole("button", { name: "Select All" })).toBeDisabled();
  });
  it("renders internal tools and server names", () => {
    render(
      <ToolPickerList
        servers={mockServers}
        selectedTools={new Set()}
        onToggleTool={vi.fn()}
        onBulkSelect={vi.fn()}
      />,
    );

    expect(screen.getByText("Internal Tools")).toBeDefined();
    expect(screen.getByText("Excel MCP")).toBeDefined();
    expect(screen.getByText("Select All")).toBeDefined();
  });

  it("ignores disabled MCP servers and does not discover their tools", async () => {
    const serversWithDisabled: McpServer[] = [
      ...mockServers,
      {
        id: "srv-disabled",
        userId: "u1",
        name: "Disabled Server",
        url: "https://example.com/disabled",
        isPublic: false,
        enabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    await act(async () => {
      render(
        <ToolPickerList
          servers={serversWithDisabled}
          selectedTools={new Set()}
          onToggleTool={vi.fn()}
          onBulkSelect={vi.fn()}
        />,
      );
    });

    expect(screen.getByText("Excel MCP")).toBeDefined();
    expect(screen.queryByText("Disabled Server")).toBeNull();
  });

  it("filters tools and servers by search", () => {
    render(
      <ToolPickerList
        servers={mockServers}
        selectedTools={new Set()}
        onToggleTool={vi.fn()}
        onBulkSelect={vi.fn()}
      />,
    );

    const searchInput = screen.getByPlaceholderText(
      "Search tools and resources...",
    );
    fireEvent.change(searchInput, { target: { value: "Excel" } });

    expect(screen.getByText("Excel MCP")).toBeDefined();
  });

  it("calls onBulkSelect when Select All is clicked", () => {
    const handleBulkSelect = vi.fn();
    render(
      <ToolPickerList
        servers={mockServers}
        selectedTools={new Set()}
        onToggleTool={vi.fn()}
        onBulkSelect={handleBulkSelect}
      />,
    );

    const selectAllBtn = screen.getByText("Select All");
    fireEvent.click(selectAllBtn);

    expect(handleBulkSelect).toHaveBeenCalledWith(
      "internal",
      ["manage_artifact", "manage_memory", "interactive_ui"],
      true,
    );
  });

  it("calls onBulkSelectBatch in a single call when provided", () => {
    const handleBulkSelect = vi.fn();
    const handleBulkSelectBatch = vi.fn();
    render(
      <ToolPickerList
        servers={mockServers}
        selectedTools={new Set()}
        onToggleTool={vi.fn()}
        onBulkSelect={handleBulkSelect}
        onBulkSelectBatch={handleBulkSelectBatch}
      />,
    );

    fireEvent.click(screen.getByText("Select All"));
    expect(handleBulkSelectBatch).toHaveBeenCalledTimes(1);
    expect(handleBulkSelectBatch).toHaveBeenCalledWith(
      [
        {
          serverId: "internal",
          toolNames: ["manage_artifact", "manage_memory", "interactive_ui"],
        },
        {
          serverId: "srv-1",
          toolNames: [],
        },
      ],
      true,
    );
    expect(handleBulkSelect).not.toHaveBeenCalled();
  });

  it("calls onBulkSelect when section checkbox on accordion header is clicked", () => {
    const handleBulkSelect = vi.fn();
    render(
      <ToolPickerList
        servers={mockServers}
        selectedTools={new Set()}
        onToggleTool={vi.fn()}
        onBulkSelect={handleBulkSelect}
      />,
    );

    const internalCheckbox = screen.getByLabelText(
      "Select all internal tools",
    );
    fireEvent.click(internalCheckbox);

    expect(handleBulkSelect).toHaveBeenCalledWith(
      "internal",
      ["manage_artifact", "manage_memory", "interactive_ui"],
      true,
    );
  });
});

describe("ToolPickerDialog", () => {
  it("displays the selection count on its default trigger", () => {
    render(<ToolPickerDialog
      selectedTools={new Set(["internal:tool:manage_artifact"])}
      onBulkSelect={vi.fn()} onToggleTool={vi.fn()}
    />);
    const trigger = screen.getByRole("button", { name: /Select Tools\s*1/ });
    expect(trigger).toBeEnabled();
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("disables the default trigger when the model does not support tools", () => {
    render(<ToolPickerDialog supportsTools={false} selectedTools={new Set()} onBulkSelect={vi.fn()} onToggleTool={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Tools Unsupported" })).toBeDisabled();
  });

  it("renders dialog with Manage Tools link and selected count", () => {
    render(
      <ToolPickerDialog
        servers={mockServers}
        selectedTools={new Set(["internal:tool:manage_artifact"])}
        onToggleTool={vi.fn()}
        onBulkSelect={vi.fn()}
        trigger={<button type="button">Open Tools</button>}
      />,
    );

    fireEvent.click(screen.getByText("Open Tools"));
    expect(screen.getByText("Select Tools")).toBeDefined();
    expect(screen.getByText("Manage Tools")).toBeDefined();
    expect(
      screen.getByText((_content, element) => {
        return element?.textContent === "1/3 selected tools";
      }),
    ).toBeDefined();
  });
});
