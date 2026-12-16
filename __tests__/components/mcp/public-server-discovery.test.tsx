import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicServerDiscovery } from "@/components/mcp/public-server-discovery";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";

const mockAddPublicServer = vi.hoisted(() => vi.fn());
vi.mock("@/actions/mcp-servers/add-public-server", () => ({
  addPublicServer: mockAddPublicServer,
}));

const mockLoadPublicMcpServers = vi.hoisted(() => vi.fn());
const mockLoadMcpServers = vi.hoisted(() => vi.fn());
let storeState: {
  publicMcpServers: PublicMcpServer[];
  mcpServers: McpServer[];
  loadPublicMcpServers: typeof mockLoadPublicMcpServers;
  loadMcpServers: typeof mockLoadMcpServers;
};

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: typeof storeState) => unknown) =>
    selector(storeState),
}));

const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

describe("PublicServerDiscovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadPublicMcpServers.mockResolvedValue(undefined);
    mockLoadMcpServers.mockResolvedValue(undefined);
    storeState = {
      publicMcpServers: [
        {
          id: "pub-1",
          userId: "other-1",
          name: "Weather Tools",
          url: "https://weather.example.com/mcp",
          authType: "none",
          enabled: true,
          isPublic: true,
          isInstalled: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "pub-2",
          userId: "other-2",
          name: "GitHub Tools",
          url: "https://github.example.com/mcp",
          authType: "oauth",
          enabled: true,
          isPublic: true,
          isInstalled: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      mcpServers: [
        {
          id: "pub-2",
          userId: "user-1",
          name: "GitHub Tools",
          url: "https://github.example.com/mcp",
          enabled: true,
          isPublic: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      loadPublicMcpServers: mockLoadPublicMcpServers,
      loadMcpServers: mockLoadMcpServers,
    };
  });

  it("installs a public server and shows 'Successfully' toast", async () => {
    mockAddPublicServer.mockResolvedValueOnce({ ok: true, value: "inst-1" });
    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(<PublicServerDiscovery onSuccess={onSuccess} onClose={onClose} />);

    const installBtn = await screen.findByRole("button", { name: /install$/i });
    expect(screen.getByRole("button", { name: /installed/i })).toBeDisabled();

    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(mockAddPublicServer).toHaveBeenCalledWith("pub-1");
      expect(mockToastSuccess).toHaveBeenCalledWith(
        'Successfully added "Weather Tools"',
      );
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("handles search filtering, clear search, and error responses", async () => {
    mockAddPublicServer.mockResolvedValueOnce({
      ok: false,
      error: { code: "CONFLICT", message: "Already owned" },
    });

    render(<PublicServerDiscovery />);

    const installBtn = await screen.findByRole("button", { name: /install$/i });
    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Already owned");
    });

    const searchInput = screen.getByPlaceholderText("Search public servers...");
    fireEvent.change(searchInput, { target: { value: "nonexistent" } });
    expect(screen.getByText("No public servers found.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /clear search/i }));
    expect(screen.getByText("Weather Tools")).toBeInTheDocument();
  });

  it("handles thrown errors during addPublicServer", async () => {
    mockAddPublicServer.mockRejectedValueOnce(new Error("Network error"));
    render(<PublicServerDiscovery />);

    const installBtn = await screen.findByRole("button", { name: /install$/i });
    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Network error");
    });
  });
});
