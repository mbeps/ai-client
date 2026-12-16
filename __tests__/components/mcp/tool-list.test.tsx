const mockDiscoverMcpServerTools = vi.hoisted(() => vi.fn());
const mockUpdateMcpToolApprovals = vi.hoisted(() => vi.fn());
const mockLoadMcpServers = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());

vi.mock("@/actions/mcp/discover-mcp-server-tools", () => ({
  discoverMcpServerTools: mockDiscoverMcpServerTools,
}));

vi.mock("@/actions/mcp-servers/update-mcp-tool-approvals", () => ({
  updateMcpToolApprovals: mockUpdateMcpToolApprovals,
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: { loadMcpServers: typeof mockLoadMcpServers }) => unknown) =>
    selector({ loadMcpServers: mockLoadMcpServers }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
  },
}));

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToolList } from "@/components/mcp/tool-list";
import type { McpServer } from "@/types/mcp/mcp-server";

function createServer(overrides: Partial<McpServer> = {}): McpServer {
  return {
    id: "srv-1",
    userId: "user-1",
    name: "Test Server",
    url: "https://example.com/mcp",
    enabled: true,
    isPublic: false,
    autoApprovedTools: ["search"],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("ToolList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadMcpServers.mockResolvedValue(undefined);
    mockDiscoverMcpServerTools.mockResolvedValue({
      ok: true,
      value: {
        tools: [
          {
            name: "search",
            description: "Search docs",
            inputSchema: {
              type: "object",
              properties: {
                query: { type: ["string", "null"], description: "Search query" },
              },
              required: ["query"],
            },
          },
          {
            name: "delete_item",
            description: "Delete an item",
            inputSchema: { type: "object", properties: {} },
          },
        ],
        resources: [],
        prompts: [],
      },
    });
  });

  it("renders per-tool approval tabs with label only on selected option and no nested buttons", async () => {
    const { container } = render(<ToolList server={createServer()} />);

    const searchAlwaysAllow = await screen.findByRole("radio", {
      name: "Always allow search",
    });
    const searchNeedsApproval = screen.getByRole("radio", {
      name: "Needs approval search",
    });
    const deleteAlwaysAllow = screen.getByRole("radio", {
      name: "Always allow delete_item",
    });
    const deleteNeedsApproval = screen.getByRole("radio", {
      name: "Needs approval delete_item",
    });

    expect(searchAlwaysAllow).toHaveAttribute("aria-checked", "true");
    expect(searchNeedsApproval).toHaveAttribute("aria-checked", "false");
    expect(searchAlwaysAllow).toHaveTextContent("Always allow");
    expect(searchNeedsApproval).not.toHaveTextContent("Needs approval");

    expect(deleteAlwaysAllow).toHaveAttribute("aria-checked", "false");
    expect(deleteNeedsApproval).toHaveAttribute("aria-checked", "true");
    expect(deleteAlwaysAllow).not.toHaveTextContent("Always allow");
    expect(deleteNeedsApproval).toHaveTextContent("Needs approval");

    // Ensure no <button> is nested inside another <button>
    const nestedButtons = container.querySelectorAll("button button");
    expect(nestedButtons).toHaveLength(0);
  });

  it("toggles a single tool approval and preserves undiscovered tool names", async () => {
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: {
        autoApprovedTools: ["search", "stale_removed_tool", "delete_item"],
      },
    });

    render(
      <ToolList
        server={createServer({
          autoApprovedTools: ["search", "stale_removed_tool"],
        })}
      />,
    );

    const deleteAlwaysAllow = await screen.findByRole("radio", {
      name: "Always allow delete_item",
    });
    fireEvent.click(deleteAlwaysAllow);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: ["search", "stale_removed_tool", "delete_item"],
        blockedTools: [],
      });
    });
    expect(mockLoadMcpServers).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalled();
  });

  it("disables auto-approval for a single tool when Needs approval is selected", async () => {
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: [], blockedTools: [] },
    });

    render(<ToolList server={createServer({ autoApprovedTools: ["search"] })} />);

    const searchNeedsApproval = await screen.findByRole("radio", {
      name: "Needs approval search",
    });
    fireEvent.click(searchNeedsApproval);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: [],
        blockedTools: [],
      });
    });
  });

  it("supports blocking a single tool and removes it from autoApprovedTools", async () => {
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: [], blockedTools: ["search"] },
    });

    render(<ToolList server={createServer({ autoApprovedTools: ["search"] })} />);

    const searchBlocked = await screen.findByRole("radio", {
      name: "Blocked search",
    });
    fireEvent.click(searchBlocked);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: [],
        blockedTools: ["search"],
      });
    });
  });

  it("preserves blocked rules for undiscovered tools across per-tool and batch updates", async () => {
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: {
        autoApprovedTools: ["search"],
        blockedTools: ["undiscovered_dangerous"],
      },
    });

    render(
      <ToolList
        server={createServer({
          autoApprovedTools: [],
          blockedTools: ["undiscovered_dangerous"],
        })}
      />,
    );

    const searchAlwaysAllow = await screen.findByRole("radio", {
      name: "Always allow search",
    });
    fireEvent.click(searchAlwaysAllow);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: ["search"],
        blockedTools: ["undiscovered_dangerous"],
      });
    });

    // Batch "Always allow" must also retain undiscovered blocked rules
    mockUpdateMcpToolApprovals.mockClear();
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: {
        autoApprovedTools: ["search", "delete_item"],
        blockedTools: ["undiscovered_dangerous"],
      },
    });

    const customTrigger = await screen.findByRole("button", {
      name: /Custom/i,
    });
    fireEvent.pointerDown(customTrigger);
    fireEvent.click(customTrigger);

    const alwaysAllowItem = await screen.findByRole("menuitem", {
      name: /Always allow/i,
    });
    fireEvent.click(alwaysAllowItem);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: ["search", "delete_item"],
        blockedTools: ["undiscovered_dangerous"],
      });
    });
  });

  it("supports batch Always allow, Needs approval, and Blocked dropdown actions", async () => {
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: ["search", "delete_item"], blockedTools: [] },
    });

    render(<ToolList server={createServer({ autoApprovedTools: [] })} />);

    const batchTrigger = await screen.findByRole("button", {
      name: /Needs approval/i,
    });
    fireEvent.pointerDown(batchTrigger);
    fireEvent.click(batchTrigger);

    const alwaysAllowItem = await screen.findByRole("menuitem", {
      name: /Always allow/i,
    });
    fireEvent.click(alwaysAllowItem);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: ["search", "delete_item"],
        blockedTools: [],
      });
    });

    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: [], blockedTools: ["search", "delete_item"] },
    });

    const updatedTrigger = await screen.findByRole("button", {
      name: /Always allow/i,
    });
    fireEvent.pointerDown(updatedTrigger);
    fireEvent.click(updatedTrigger);

    const blockedItem = await screen.findByRole("menuitem", {
      name: /Blocked/i,
    });
    fireEvent.click(blockedItem);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: [],
        blockedTools: ["search", "delete_item"],
      });
    });

    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: [], blockedTools: [] },
    });

    const blockedTrigger = await screen.findByRole("button", {
      name: /Blocked/i,
    });
    fireEvent.pointerDown(blockedTrigger);
    fireEvent.click(blockedTrigger);

    const needsApprovalItem = await screen.findByRole("menuitem", {
      name: /Needs approval/i,
    });
    fireEvent.click(needsApprovalItem);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: [],
        blockedTools: [],
      });
    });
  });

  it("shows Custom in batch dropdown when tools have mixed approval states", async () => {
    render(<ToolList server={createServer({ autoApprovedTools: ["search"] })} />);

    const batchTrigger = await screen.findByRole("button", {
      name: /Custom/i,
    });
    expect(batchTrigger).toBeInTheDocument();
  });

  it("reverts optimistic state and shows error toast when update fails", async () => {
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: false,
      error: { code: "NOT_FOUND", message: "Server not found" },
    });

    render(<ToolList server={createServer({ autoApprovedTools: [] })} />);

    const searchAlwaysAllow = await screen.findByRole("radio", {
      name: "Always allow search",
    });
    expect(searchAlwaysAllow).toHaveAttribute("aria-checked", "false");

    fireEvent.click(searchAlwaysAllow);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Server not found");
    });
    expect(searchAlwaysAllow).toHaveAttribute("aria-checked", "false");
  });

  it("renders tool description and parameter schema when accordion is expanded", async () => {
    render(<ToolList server={createServer()} />);

    const trigger = await screen.findByRole("button", { name: /search/i });
    fireEvent.click(trigger);

    expect(await screen.findByText("Search docs")).toBeInTheDocument();
    expect(screen.getByText("query")).toBeInTheDocument();
    expect(screen.getByText("Search query")).toBeInTheDocument();
  });

  it("preserves undiscovered autoApprovedTools including wildcard and sets roving tabIndex on radios", async () => {
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: {
        autoApprovedTools: ["*", "undiscovered_tool", "search"],
        blockedTools: [],
      },
    });

    render(
      <ToolList
        server={createServer({
          autoApprovedTools: ["*", "undiscovered_tool"],
        })}
      />,
    );

    const searchAlwaysAllow = await screen.findByRole("radio", {
      name: "Always allow search",
    });
    const searchNeedsApproval = screen.getByRole("radio", {
      name: "Needs approval search",
    });
    expect(searchNeedsApproval).toHaveAttribute("tabindex", "0");
    expect(searchAlwaysAllow).toHaveAttribute("tabindex", "-1");

    fireEvent.click(searchAlwaysAllow);

    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: ["*", "undiscovered_tool", "search"],
        blockedTools: [],
      });
    });
  });

  it("supports arrow-key navigation with wrap-around focus and selection in tool approval radiogroup", async () => {
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: [], blockedTools: [] },
    });

    const parentKeyDown = vi.fn();
    render(
      <div onKeyDown={parentKeyDown}>
        <ToolList server={createServer({ autoApprovedTools: ["search"] })} />
      </div>,
    );

    const searchAlwaysAllow = await screen.findByRole("radio", {
      name: "Always allow search",
    });
    const searchNeedsApproval = screen.getByRole("radio", {
      name: "Needs approval search",
    });
    const searchBlocked = screen.getByRole("radio", {
      name: "Blocked search",
    });

    searchAlwaysAllow.focus();
    expect(document.activeElement).toBe(searchAlwaysAllow);

    // ArrowRight moves from Always allow -> Needs approval
    fireEvent.keyDown(searchAlwaysAllow, { key: "ArrowRight" });
    expect(document.activeElement).toBe(searchNeedsApproval);
    expect(parentKeyDown).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: [],
        blockedTools: [],
      });
      expect(searchNeedsApproval).not.toBeDisabled();
    });

    // ArrowDown moves from Needs approval -> Blocked
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: [], blockedTools: ["search"] },
    });
    fireEvent.keyDown(searchNeedsApproval, { key: "ArrowDown" });
    expect(document.activeElement).toBe(searchBlocked);
    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: [],
        blockedTools: ["search"],
      });
      expect(searchBlocked).not.toBeDisabled();
    });

    // ArrowRight from Blocked wraps around -> Always allow
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: ["search"], blockedTools: [] },
    });
    fireEvent.keyDown(searchBlocked, { key: "ArrowRight" });
    expect(document.activeElement).toBe(searchAlwaysAllow);
    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: ["search"],
        blockedTools: [],
      });
      expect(searchAlwaysAllow).not.toBeDisabled();
    });

    // ArrowLeft from Always allow wraps around -> Blocked
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: [], blockedTools: ["search"] },
    });
    fireEvent.keyDown(searchAlwaysAllow, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(searchBlocked);
    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: [],
        blockedTools: ["search"],
      });
      expect(searchBlocked).not.toBeDisabled();
    });

    // ArrowUp moves from Blocked -> Needs approval and stops propagation to ancestors
    mockUpdateMcpToolApprovals.mockResolvedValue({
      ok: true,
      value: { autoApprovedTools: [], blockedTools: [] },
    });
    fireEvent.keyDown(searchBlocked, { key: "ArrowUp" });
    expect(document.activeElement).toBe(searchNeedsApproval);
    expect(parentKeyDown).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mockUpdateMcpToolApprovals).toHaveBeenCalledWith({
        serverId: "srv-1",
        autoApprovedTools: [],
        blockedTools: [],
      });
      expect(searchNeedsApproval).not.toBeDisabled();
    });
  });

  it("rolls back approval state and shows toast.error when updateMcpToolApprovals throws", async () => {
    mockUpdateMcpToolApprovals.mockRejectedValueOnce(new Error("Network failure"));

    render(<ToolList server={createServer({ autoApprovedTools: ["search"] })} />);

    const deleteAlwaysAllow = await screen.findByRole("radio", {
      name: "Always allow delete_item",
    });
    fireEvent.click(deleteAlwaysAllow);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        "Failed to update tool approval settings",
      );
      expect(deleteAlwaysAllow).toHaveAttribute("aria-checked", "false");
    });
  });

  it("formats array prop.type as union string", async () => {
    render(<ToolList server={createServer()} />);
    fireEvent.click(await screen.findByText("search"));
    expect(screen.getByText("string | null")).toBeInTheDocument();
  });

  it("handles undefined approval arrays, scalar prop types, missing inputSchema properties, and keyboard no-ops", async () => {
    mockDiscoverMcpServerTools.mockResolvedValueOnce({
      ok: true,
      value: {
        tools: [
          {
            name: "ping",
            description: "Ping server",
            inputSchema: {
              type: "object",
              properties: {
                target: { type: "string", description: "Target host" },
              },
            },
          },
          {
            name: "status",
            description: "",
            inputSchema: { type: "object" },
          },
        ],
        resources: [],
        prompts: [],
      },
    });

    const { rerender } = render(
      <ToolList
        server={createServer({
          autoApprovedTools: undefined,
          blockedTools: undefined,
        })}
      />,
    );

    const pingNeedsApproval = await screen.findByRole("radio", {
      name: "Needs approval ping",
    });

    // Non-arrow key is ignored
    fireEvent.keyDown(pingNeedsApproval, { key: "Enter" });
    expect(mockUpdateMcpToolApprovals).not.toHaveBeenCalled();

    // Clicking already selected radio is a no-op
    fireEvent.click(pingNeedsApproval);
    expect(mockUpdateMcpToolApprovals).not.toHaveBeenCalled();

    // Expand ping to verify scalar prop.type rendering
    fireEvent.click(screen.getByText("ping"));
    expect(screen.getByText("string")).toBeInTheDocument();

    // Expand status (no properties)
    fireEvent.click(screen.getByText("status"));

    // Simulate disabled radio group keyDown while saving
    let resolveSave!: (v: unknown) => void;
    mockUpdateMcpToolApprovals.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    const pingAlwaysAllow = screen.getByRole("radio", {
      name: "Always allow ping",
    });
    fireEvent.click(pingAlwaysAllow);
    expect(pingAlwaysAllow).toBeDisabled();
    fireEvent.keyDown(pingAlwaysAllow, { key: "ArrowRight" });
    expect(mockUpdateMcpToolApprovals).toHaveBeenCalledTimes(1);

    resolveSave({ ok: true, value: { autoApprovedTools: ["ping"], blockedTools: [] } });
    await waitFor(() => {
      expect(pingAlwaysAllow).not.toBeDisabled();
    });

    // Trigger batch dropdown clicking already-active state ("Always allow") -> no-op
    rerender(
      <ToolList
        server={createServer({
          autoApprovedTools: ["ping", "status"],
          blockedTools: [],
        })}
      />,
    );
    const user = userEvent.setup();
    const batchTrigger = screen.getByRole("button", { name: /always allow/i });
    await user.click(batchTrigger);
    const menuItems = screen.getAllByRole("menuitem");
    await user.click(menuItems[1]);
    expect(mockUpdateMcpToolApprovals).toHaveBeenCalledTimes(1);
  });
});
