import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// jsdom doesn't implement ResizeObserver (used by Radix UI components)
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

// ─── Hoisted Mocks ─────────────────────────────────────────────────────────
const mockPush = vi.hoisted(() => vi.fn());
const mockReplace = vi.hoisted(() => vi.fn());
const mockRefresh = vi.hoisted(() => vi.fn());
const mockNotFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
let currentParamId = "server-1";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: currentParamId }),
  useRouter: () => ({ push: mockPush, replace: mockReplace, refresh: mockRefresh }),
  notFound: () => mockNotFound(),
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: vi.fn().mockReturnValue({
      withOptions: vi.fn().mockReturnValue({}),
    }),
  },
  useQueryState: vi.fn((_key, _options) => ["tools", vi.fn()]),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

// ─── Safety-Net Mocks ──────────────────────────────────────────────────────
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
vi.mock("@/drizzle/db", () => ({ db: {} }));
vi.mock("@/lib/auth/auth", () => ({ auth: {} }));

// ─── Action Mocks ──────────────────────────────────────────────────────────
vi.mock("@/actions/mcp-servers/list-mcp-servers", () => ({
  listMcpServers: vi.fn(),
}));
vi.mock("@/actions/mcp-servers/toggle-mcp-server", () => ({
  toggleMcpServer: vi.fn(),
}));

// ─── Component Mocks ───────────────────────────────────────────────────────
vi.mock("@/components/mcp/tool-list", () => ({
  ToolList: () => <div data-testid="tool-list">ToolList</div>,
}));
vi.mock("@/components/mcp/resource-list", () => ({
  ResourceList: () => <div data-testid="resource-list">ResourceList</div>,
}));
vi.mock("@/components/mcp/edit-server-form", () => ({
  EditServerForm: () => <div data-testid="edit-server-form">EditServerForm</div>,
}));
vi.mock("@/components/mcp/server-settings", () => ({
  ServerSettings: () => <div data-testid="server-settings">ServerSettings</div>,
}));
vi.mock("@/components/mcp/server-sharing-tab", () => ({
  ServerSharingTab: () => (
    <div data-testid="server-sharing-tab">ServerSharingTab</div>
  ),
}));

import React from "react";
import { listMcpServers } from "@/actions/mcp-servers/list-mcp-servers";
import { toggleMcpServer } from "@/actions/mcp-servers/toggle-mcp-server";
import McpServerPage from "@/app/settings/connectors/[id]/page";
import { useAppStore } from "@/lib/store/use-app-store";
import type { McpServer } from "@/types/mcp/mcp-server";

class TestErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div data-testid="error-boundary">{this.state.error?.message}</div>
      );
    }
    return this.props.children;
  }
}

const mockServer: McpServer = {
  id: "server-1",
  userId: "user-1",
  name: "GitHub Tools",
  url: "https://mcp.github.com/sse",
  headers: "{}",
  isPublic: false,
  enabled: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("McpServerPage (Connector Detail Page)", () => {
  beforeEach(() => {
    mockNotFound.mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    currentParamId = "server-1";
    useAppStore.setState({
      chats: {},
      projects: [],
      assistants: [],
      prompts: [],
      skills: [],
      knowledgebases: [],
      mcpServers: [],
      publicMcpServers: [],
    });
    vi.clearAllMocks();
  });

  it("renders loading skeleton on initial mount when mcpServers is empty and calls loadMcpServers", () => {
    // Keep listMcpServers pending so loading state remains active
    vi.mocked(listMcpServers).mockReturnValue(new Promise(() => {}));

    render(<McpServerPage />);

    expect(screen.getByTestId("entity-detail-skeleton")).toBeInTheDocument();
    expect(listMcpServers).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("GitHub Tools")).not.toBeInTheDocument();
  });

  it("renders server details once mcpServers are loaded", () => {
    useAppStore.setState({
      mcpServers: [mockServer],
    });

    render(<McpServerPage />);

    expect(screen.getByText("GitHub Tools")).toBeInTheDocument();
    expect(screen.getByText("Back to Connectors")).toBeInTheDocument();
    expect(screen.getByTestId("tool-list")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /sharing/i })).toBeInTheDocument();
  });

  it("does not render sharing tab for installed community servers", () => {
    useAppStore.setState({
      mcpServers: [{ ...mockServer, isInstalled: true }],
    });

    render(<McpServerPage />);

    expect(screen.getByText("GitHub Tools")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /sharing/i })).not.toBeInTheDocument();
  });

  it("toggles server enabled state and reloads mcpServers", async () => {
    useAppStore.setState({
      mcpServers: [mockServer],
    });
    vi.mocked(toggleMcpServer).mockResolvedValueOnce({
      ok: true,
      value: {
        id: "server-1",
        userId: "user-1",
        name: "GitHub Tools",
        url: "https://mcp.github.com/sse",
        headers: null,
        enabled: false,
        isPublic: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    } as any);
    vi.mocked(listMcpServers).mockResolvedValueOnce({
      ok: true,
      value: [{ ...mockServer, enabled: false }],
    } as any);

    render(<McpServerPage />);

    const switchEl = screen.getByRole("button", { name: "Disable connector" });
    fireEvent.click(switchEl);

    await waitFor(() => {
      expect(toggleMcpServer).toHaveBeenCalledWith("server-1");
      expect(listMcpServers).toHaveBeenCalled();
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it("calls notFound immediately when id is 'new'", () => {
    currentParamId = "new";
    expect(() => render(<McpServerPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("triggers notFound() after 1 refresh when server is not found in non-empty mcpServers", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listMcpServers).mockResolvedValue({ ok: true, value: [] } as any);
    useAppStore.setState({
      mcpServers: [{ ...mockServer, id: "other-server" }],
    });

    render(
      <TestErrorBoundary>
        <McpServerPage />
      </TestErrorBoundary>,
    );

    expect(screen.getByTestId("entity-detail-skeleton")).toBeInTheDocument();
    await waitFor(() => {
      expect(listMcpServers).toHaveBeenCalledTimes(1);
      expect(mockNotFound).toHaveBeenCalled();
    });
    expect(screen.getByTestId("error-boundary")).toHaveTextContent(
      "NEXT_NOT_FOUND",
    );
    consoleSpy.mockRestore();
  });

  it("refreshes again when navigating from unseen ID A to unseen ID B", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listMcpServers)
      .mockResolvedValueOnce({
        ok: true,
        value: [{ ...mockServer, id: "unseen-a", name: "Server A" }],
      } as any)
      .mockResolvedValueOnce({ ok: true, value: [] } as any);
    currentParamId = "unseen-a";

    const { rerender } = render(
      <TestErrorBoundary>
        <McpServerPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(listMcpServers).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Server A")).toBeInTheDocument();
    });

    currentParamId = "unseen-b";
    rerender(
      <TestErrorBoundary>
        <McpServerPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(listMcpServers).toHaveBeenCalledTimes(2);
      expect(mockNotFound).toHaveBeenCalled();
    });
    consoleSpy.mockRestore();
  });

  it("triggers notFound() when loadMcpServers completes and server is not found", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listMcpServers).mockResolvedValue({ ok: true, value: [] } as any);

    render(
      <TestErrorBoundary>
        <McpServerPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockNotFound).toHaveBeenCalled();
    });
    expect(screen.getByTestId("error-boundary")).toHaveTextContent(
      "NEXT_NOT_FOUND",
    );

    consoleSpy.mockRestore();
  });

  it("toasts OAuth error and handles toggle failures", async () => {
    const { toast } = await import("sonner");
    window.history.replaceState(
      {},
      "",
      "/settings/connectors/server-1?error=access_denied&error_description=Denied&ref=ref-1",
    );
    useAppStore.setState({ mcpServers: [mockServer] });
    vi.mocked(toggleMcpServer).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "" },
    } as any);

    render(<McpServerPage />);

    expect(toast.error).toHaveBeenCalledWith(
      "OAuth connection failed: Denied (Ref: ref-1)",
    );

    const switchEl = screen.getByRole("button", { name: "Disable connector" });
    fireEvent.click(switchEl);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to toggle server state");
    });

    vi.mocked(toggleMcpServer).mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(switchEl);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledTimes(3);
    });
  });

  it("toasts OAuth success and strips oauth params while preserving tab", () => {
    window.history.replaceState(
      {},
      "",
      "/settings/connectors/server-1?tab=config&oauth=connected",
    );
    useAppStore.setState({ mcpServers: [mockServer] });

    render(<McpServerPage />);

    expect(mockReplace).toHaveBeenCalledWith(
      "/settings/connectors/server-1?tab=config",
      { scroll: false },
    );
  });

  it("ignores non-oauth query params and handles oauth error without description/ref and toggle message", async () => {
    const { toast } = await import("sonner");
    window.history.replaceState({}, "", "/settings/connectors/server-1?tab=tools");
    useAppStore.setState({ mcpServers: [mockServer] });

    const { rerender } = render(<McpServerPage />);
    expect(mockReplace).not.toHaveBeenCalled();

    window.history.replaceState(
      {},
      "",
      "/settings/connectors/server-1?error=server_error",
    );
    rerender(<McpServerPage />);
    expect(toast.error).toHaveBeenCalledWith(
      "OAuth connection failed: server_error",
    );

    vi.mocked(toggleMcpServer).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Custom toggle error" },
    } as any);
    fireEvent.click(screen.getByRole("button", { name: "Disable connector" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Custom toggle error");
    });

    // Toggle disabled server to enabled + error_description without error param
    window.history.replaceState(
      {},
      "",
      "/settings/connectors/server-1?error_description=OnlyDesc",
    );
    useAppStore.setState({
      mcpServers: [{ ...mockServer, enabled: false }],
    });
    vi.mocked(toggleMcpServer).mockResolvedValueOnce({
      ok: true,
      value: { ...mockServer, enabled: true },
    } as any);
    vi.mocked(listMcpServers).mockResolvedValueOnce({
      ok: true,
      value: [{ ...mockServer, enabled: true }],
    } as any);

    rerender(<McpServerPage />);
    fireEvent.click(screen.getByRole("button", { name: "Enable connector" }));
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("GitHub Tools enabled");
    });
  });
});
