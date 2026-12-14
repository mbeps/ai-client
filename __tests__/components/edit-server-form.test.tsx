import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { updateInstalledServerHeaders } from "@/actions/mcp-servers/update-installed-server-headers";
import { updateMcpServer } from "@/actions/mcp-servers/update-mcp-server";
import { EditServerForm } from "@/components/mcp/edit-server-form";
import type { McpServer } from "@/types/mcp/mcp-server";

// jsdom doesn't implement ResizeObserver (used by Radix UI components)
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

// ─── Hoisted mock variables ────────────────────────────────────────────────
const mockRefresh = vi.hoisted(() => vi.fn());
const mockLoadMcpServers = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

// ─── Mocks ─────────────────────────────────────────────────────────────────
vi.mock("next/navigation", () => ({
  useRouter: vi.fn().mockReturnValue({ refresh: mockRefresh }),
}));

vi.mock("@/actions/mcp-servers/update-mcp-server", () => ({
  updateMcpServer: vi.fn(),
}));

vi.mock(
  "@/actions/mcp-servers/update-installed-server-headers",
  () => ({
    updateInstalledServerHeaders: vi.fn(),
  }),
);

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: vi.fn((selector) =>
    selector({
      loadMcpServers: mockLoadMcpServers,
    }),
  ),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

// ─── Fixture ───────────────────────────────────────────────────────────────
const serverWithAuthHeader: McpServer = {
  id: "srv-1",
  userId: "user-1",
  name: "Test Server",
  url: "https://mcp.example.com/sse",
  headers: '{"Authorization": "Bearer secret-token"}',
  isPublic: false,
  enabled: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

// ─── Tests ─────────────────────────────────────────────────────────────────
describe("EditServerForm — header masking (SEC-07)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not expose saved auth token in the DOM", () => {
    render(<EditServerForm server={serverWithAuthHeader} />);
    expect(screen.queryByText(/secret-token/)).toBeNull();
  });

  it("renders the API key input directly when server has headers", () => {
    render(<EditServerForm server={serverWithAuthHeader} />);
    // Placeholder is the "saved" hint since server has headers
    const apiKeyInput = screen.getByPlaceholderText(
      /Saved — enter new value to update/,
    );
    expect((apiKeyInput as HTMLInputElement).value).toBe("");
  });

  it("does not render API key input or accordion when server has no auth", () => {
    const noAuthServer: McpServer = {
      ...serverWithAuthHeader,
      headers: null,
      authType: "none",
    };
    render(<EditServerForm server={noAuthServer} />);
    expect(
      screen.queryByRole("button", { name: /advanced settings/i }),
    ).toBeNull();
    expect(screen.queryByLabelText(/api key/i)).toBeNull();
  });
});

describe("EditServerForm — submission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(updateInstalledServerHeaders).mockResolvedValue({
      ok: true,
      value: undefined,
    } as any);
    vi.mocked(updateMcpServer).mockResolvedValue({
      ok: true,
      value: undefined,
    } as any);
  });

  it("submits installed server by updating headers and reloading store", async () => {
    const installedServer: McpServer = {
      ...serverWithAuthHeader,
      isInstalled: true,
      installId: "inst-1",
    };
    render(<EditServerForm server={installedServer} />);
    const submitBtn = screen.getByRole("button", { name: /save changes/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(updateInstalledServerHeaders).toHaveBeenCalledWith(
        "srv-1",
        "",
        false,
        undefined,
      );
      expect(updateMcpServer).not.toHaveBeenCalled();
      expect(mockLoadMcpServers).toHaveBeenCalled();
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it("supports clearHeaders and subscriber OAuth credentials on installed servers (UG-13)", async () => {
    const installedOAuthServer: McpServer = {
      ...serverWithAuthHeader,
      authType: "oauth",
      headers: null,
      oauthClientId: "sub-id",
      isInstalled: true,
      installId: "inst-1",
    };
    render(<EditServerForm server={installedOAuthServer} />);

    // authType tabs should be disabled when isInstalled
    const noAuthTab = screen.getByRole("tab", { name: /no auth/i });
    expect(noAuthTab).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      expect(updateInstalledServerHeaders).toHaveBeenCalledWith(
        "srv-1",
        "",
        false,
        { oauthClientId: "sub-id", oauthClientSecret: undefined },
      );
    });
  });

  it("submits owned server by calling updateMcpServer and reloading store", async () => {
    const ownedServer: McpServer = {
      ...serverWithAuthHeader,
      isInstalled: false,
    };
    render(<EditServerForm server={ownedServer} />);
    const submitBtn = screen.getByRole("button", { name: /save changes/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(updateMcpServer).toHaveBeenCalledWith("srv-1", {
        name: "Test Server",
        url: "https://mcp.example.com/sse",
        headers: "",
        isPublic: false,
        authType: "headers",
        oauthClientId: "",
        oauthClientSecret: "",
        oauthScope: "",
      });
      expect(updateInstalledServerHeaders).not.toHaveBeenCalled();
      expect(mockLoadMcpServers).toHaveBeenCalled();
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it("renders OAuth tab and status for OAuth configured server", () => {
    const oauthServer: McpServer = {
      ...serverWithAuthHeader,
      authType: "oauth",
      oauthConnected: true,
    };
    render(<EditServerForm server={oauthServer} />);
    expect(screen.getByText("OAuth Status")).toBeDefined();
    expect(screen.getByText("Connected")).toBeDefined();
    expect(screen.getByRole("button", { name: /disconnect/i })).toBeDefined();
  });

  it("renders Connect Account button when OAuth server is not connected", () => {
    const oauthServer: McpServer = {
      ...serverWithAuthHeader,
      authType: "oauth",
      oauthConnected: false,
    };
    render(<EditServerForm server={oauthServer} />);
    expect(screen.getByText("OAuth Status")).toBeDefined();
    expect(screen.getByText("Not Connected")).toBeDefined();
    expect(screen.getByRole("button", { name: /connect account/i })).toBeDefined();
  });

  it("does not render public server toggle in configuration form", () => {
    render(<EditServerForm server={serverWithAuthHeader} />);
    expect(screen.queryByLabelText(/public server/i)).toBeNull();
  });
});
