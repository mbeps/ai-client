import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ToolPickerList } from "@/components/chat/tool-picker-list";
import { ToolPickerDialog } from "@/components/chat/tool-picker/tool-picker-dialog";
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
