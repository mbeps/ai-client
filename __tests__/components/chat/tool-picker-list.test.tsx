import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("reports effective selected count via onSelectedCountChange", async () => {
    const onSelectedCountChange = vi.fn();
    await act(async () => {
      render(
        <ToolPickerList
          servers={mockServers}
          selectedTools={
            new Set(["internal:tool:manage_artifact", "srv-missing:tool:gone"])
          }
          onToggleTool={vi.fn()}
          onBulkSelect={vi.fn()}
          onSelectedCountChange={onSelectedCountChange}
        />,
      );
    });
    expect(onSelectedCountChange).toHaveBeenLastCalledWith(1);
  });
});

describe("ToolPickerList server discovery", () => {
  const discover = vi.mocked(discoverMcpServerTools);
  const readTool = { name: "read_document", description: "Read a document", inputSchema: { type: "object" } };
  const listTool = { name: "list_documents", description: "List document names", inputSchema: { type: "object" } };
  function discovered(...tools: Array<typeof readTool>): Awaited<ReturnType<typeof discoverMcpServerTools>> {
    return { ok: true, value: { tools, resources: [], prompts: [] } };
  }

  it("keeps the selection count pending until discovery completes and reuses the loaded tools", async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof discoverMcpServerTools>>>();
    discover.mockClear().mockReturnValueOnce(pending.promise);
    const props = {
      selectedTools: new Set(["srv-1:tool:*"]),
      onToggleTool: vi.fn(),
      onBulkSelect: vi.fn(),
      onSelectedCountChange: vi.fn(),
    };
    const { rerender } = render(<ToolPickerList servers={mockServers} {...props} />);
    fireEvent.click(screen.getByText("Excel MCP"));
    expect(screen.getByText("Discovering tools...")).toBeInTheDocument();
    expect(props.onSelectedCountChange).not.toHaveBeenCalled();

    await act(async () => pending.resolve(discovered(readTool, listTool)));
    expect(props.onSelectedCountChange).toHaveBeenLastCalledWith(2);
    fireEvent.click(screen.getByText("read_document"));
    expect(props.onBulkSelect.mock.calls).toEqual([
      ["srv-1", [], false],
      ["srv-1", ["list_documents"], true],
    ]);
    expect(props.onToggleTool).not.toHaveBeenCalled();

    rerender(<ToolPickerList servers={[...mockServers]} {...props} />);
    fireEvent.click(screen.getByText("Excel MCP"));
    expect(screen.queryByText("read_document")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Excel MCP"));
    expect(screen.getByText("read_document")).toBeInTheDocument();
    expect(discover).toHaveBeenCalledExactlyOnceWith("srv-1");
  });

  it("filters by tool descriptions and displays an empty search result", async () => {
    discover.mockResolvedValueOnce(discovered(readTool, listTool));
    render(<ToolPickerList servers={mockServers} selectedTools={new Set()} onToggleTool={vi.fn()} onBulkSelect={vi.fn()} maxHeight="300px" />);
    const search = screen.getByPlaceholderText("Search tools and resources...");
    fireEvent.change(search, { target: { value: "read a document" } });
    expect(await screen.findByText("read_document")).toBeInTheDocument();
    expect(screen.queryByText("list_documents")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "no-match" } });
    expect(screen.getByText('No tools found matching "no-match"')).toBeInTheDocument();
  });

  it.each([
    ["result", "Discovery unavailable"],
    ["empty-message", "Failed to load"],
    ["exception", "Discovery unavailable"],
    ["unknown-exception", "Failed to load"],
  ] as const)("offers a retry after a discovery %s", async (kind, message) => {
    discover.mockClear();
    if (kind === "exception") discover.mockRejectedValueOnce(new Error(message));
    else if (kind === "unknown-exception") discover.mockRejectedValueOnce(null);
    else discover.mockResolvedValueOnce({
      ok: false, error: { code: "INTERNAL", ref: "test", message: kind === "result" ? message : "" },
    });
    discover.mockResolvedValueOnce(discovered(readTool));

    const onToggleTool = vi.fn();
    render(<ToolPickerList servers={mockServers} selectedTools={new Set()} onToggleTool={onToggleTool} onBulkSelect={vi.fn()} />);
    fireEvent.click(screen.getByText("Excel MCP"));
    expect(await screen.findByText(message)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText(message)).not.toBeInTheDocument());
    fireEvent.click(await screen.findByText("read_document"));
    expect(onToggleTool).toHaveBeenCalledExactlyOnceWith("srv-1", "read_document");
    expect(discover).toHaveBeenCalledTimes(2);
  });

  it("selects only permitted built-ins while external discovery is pending", async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof discoverMcpServerTools>>>();
    discover.mockReturnValueOnce(pending.promise);
    const onBulkSelectBatch = vi.fn();
    const allIds = PICKER_INTERNAL_TOOLS.map(({ id }) => id);
    const { rerender } = render(<ToolPickerList
      servers={mockServers}
      excludedInternalToolIds={allIds.slice(1)}
      selectedTools={new Set()}
      onToggleTool={vi.fn()}
      onBulkSelect={vi.fn()}
      onBulkSelectBatch={onBulkSelectBatch}
    />);
    fireEvent.click(screen.getByRole("button", { name: "Select All" }));
    expect(onBulkSelectBatch).toHaveBeenCalledExactlyOnceWith(
      [
        { serverId: "internal", toolNames: [PICKER_INTERNAL_TOOLS[0].toolName] },
        { serverId: "srv-1", toolNames: [] },
      ],
      true,
    );

    rerender(<ToolPickerList
      servers={[]}
      excludedInternalToolIds={allIds}
      selectedTools={new Set()}
      onToggleTool={vi.fn()}
      onBulkSelect={vi.fn()}
    />);
    expect(screen.getByRole("button", { name: "Select All" })).toBeDisabled();
    await act(async () => pending.resolve(discovered()));
  });

  it.each(["resolve", "reject"] as const)("ignores discovery requests that %s after unmount", async (settle) => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof discoverMcpServerTools>>>();
    discover.mockReturnValueOnce(pending.promise);
    const onSelectedCountChange = vi.fn();
    const view = render(<ToolPickerList
      servers={mockServers}
      selectedTools={new Set()}
      onToggleTool={vi.fn()}
      onBulkSelect={vi.fn()}
      onSelectedCountChange={onSelectedCountChange}
    />);
    view.unmount();
    await act(async () => {
      if (settle === "resolve") pending.resolve(discovered(readTool));
      else pending.reject(new Error("Connector went offline"));
    });
    expect(onSelectedCountChange).not.toHaveBeenCalled();
  });
});
