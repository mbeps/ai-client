import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { disconnectMcpOAuth } from "@/actions/mcp-servers/disconnect-mcp-oauth";
import { initiateMcpOAuth } from "@/actions/mcp-servers/initiate-mcp-oauth";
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

vi.mock("@/actions/mcp-servers/initiate-mcp-oauth", () => ({
  initiateMcpOAuth: vi.fn(),
}));

vi.mock("@/actions/mcp-servers/disconnect-mcp-oauth", () => ({
  disconnectMcpOAuth: vi.fn(),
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

  it.each([false, true])("describes a hidden set without guessing its contents (installed: %s)", (isInstalled) => {
    render(
      <EditServerForm server={{ ...serverWithAuthHeader, headers: "[REDACTED]", isInstalled }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Advanced Settings" }));

    expect(screen.getByPlaceholderText("Saved headers hidden")).toHaveValue("");
    expect(screen.getByPlaceholderText("Authorization")).toHaveValue("Authorization");
    expect(screen.getByText(/without an API key or a complete header pair, the saved set is kept/i)).toBeVisible();
    expect(screen.getByText("No additional headers entered.")).toBeVisible();
    expect(screen.queryByText(/your API key is saved|no additional headers configured|\[REDACTED\]/i)).not.toBeInTheDocument();
  });

  it("does not claim there is a saved set for a connector with no headers", () => {
    render(<EditServerForm server={{ ...serverWithAuthHeader, authType: "headers", headers: null }} />);
    expect(screen.queryByPlaceholderText("Saved headers hidden")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/enter API key or token/i)).toHaveValue("");
  });

  it("does not render API key input or accordion when server has no auth", () => {
    const noAuthServer: McpServer = {
      ...serverWithAuthHeader,
      headers: null,
      authType: undefined,
      url: undefined,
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

    fireEvent.click(screen.getByRole("button", { name: "Advanced Settings" }));
    fireEvent.change(screen.getByLabelText("Client ID (Optional)"), { target: { value: "" } });
    fireEvent.change(screen.getByPlaceholderText("Installed server client secret"), {
      target: { value: "new-subscriber-secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(updateInstalledServerHeaders).toHaveBeenLastCalledWith(
        "srv-1", "", false, { oauthClientId: "", oauthClientSecret: "new-subscriber-secret" },
      ),
    );
  });

  it.each(["", "qa-value"])("explains and submits clear or replacement for header value %j", async (value) => {
    render(<EditServerForm server={{ ...serverWithAuthHeader, headers: "[REDACTED]", isInstalled: true }} />);
    const clear = screen.getByRole("switch", { name: /clear saved headers on save/i });
    expect(clear).not.toBeChecked();
    fireEvent.click(clear);
    fireEvent.click(screen.getByRole("button", { name: "Advanced Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
    fireEvent.change(screen.getByPlaceholderText(/Header Name \(e.g./), { target: { value: "X-QA" } });
    fireEvent.change(screen.getByPlaceholderText("Header Value"), { target: { value } });
    expect(screen.getByText(/without an API key or a complete header pair, the saved set is removed/i)).toBeVisible();
    expect(screen.getByText(/an API key or any complete header pair replaces the entire set/i)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      expect(updateInstalledServerHeaders).toHaveBeenCalledWith(
        "srv-1", value ? JSON.stringify({ "X-QA": value }) : "", true, undefined,
      );
      expect(clear).not.toBeChecked();
    });
  });

  it.each([
    { installed: false, message: "Owner save rejected", expected: "Owner save rejected" },
    { installed: false, message: "", expected: "Failed to update server" },
    { installed: false, message: null, expected: "Failed to update server" },
    { installed: true, message: "Subscriber save rejected", expected: "Subscriber save rejected" },
    { installed: true, message: "", expected: "Failed to update configuration" },
    { installed: true, message: null, expected: "Failed to update headers" },
  ])("does not announce success for a failed save ($installed, $message)", async ({ installed, message, expected }) => {
    const action = vi.mocked(installed ? updateInstalledServerHeaders : updateMcpServer);
    if (message === null) action.mockRejectedValueOnce(new Error("Network failure"));
    else action.mockResolvedValueOnce({ ok: false, error: { code: "INVALID_INPUT", message } });

    render(<EditServerForm server={{ ...serverWithAuthHeader, isInstalled: installed }} />);
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expected));
    expect(toast.success).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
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

describe("EditServerForm — OAuth outcomes", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    { message: "OAuth not available", expected: "OAuth not available" },
    { message: "", expected: "Failed to initiate OAuth" },
    { message: null, expected: "Failed to initiate OAuth authorization" },
  ])("reports connection failures ($message)", async ({ message, expected }) => {
    if (message === null) vi.mocked(initiateMcpOAuth).mockRejectedValueOnce(new Error("Network failure"));
    else vi.mocked(initiateMcpOAuth).mockResolvedValueOnce({ ok: false, error: { code: "INVALID_INPUT", message } });
    render(<EditServerForm server={{ ...serverWithAuthHeader, authType: "oauth", oauthConnected: false }} />);
    fireEvent.click(screen.getByRole("button", { name: /connect account/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expected));
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("refreshes an already-authorized OAuth connection", async () => {
    vi.mocked(initiateMcpOAuth).mockResolvedValueOnce({ ok: true, value: { alreadyAuthorized: true } });
    render(<EditServerForm server={{ ...serverWithAuthHeader, authType: "oauth", oauthConnected: false }} />);
    fireEvent.click(screen.getByRole("button", { name: /connect account/i }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce());
    expect(toast.success).toHaveBeenCalledWith("OAuth already authorized");
  });

  it.each([undefined, "#qa-oauth-redirect"])("handles the OAuth redirect result (%s)", async (authorizationUrl) => {
    vi.mocked(initiateMcpOAuth).mockResolvedValueOnce({ ok: true, value: { authorizationUrl } });
    render(<EditServerForm server={{ ...serverWithAuthHeader, authType: "oauth", oauthConnected: false }} />);
    const connect = screen.getByRole("button", { name: /connect account/i });
    fireEvent.click(connect);
    await waitFor(() => expect(connect).toBeEnabled());
    expect(location.hash).toBe(authorizationUrl ?? "");
    history.replaceState(null, "", location.pathname);
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it.each([
    { message: "Disconnect denied", expected: "Disconnect denied" },
    { message: "", expected: "Failed to disconnect OAuth" },
    { message: null, expected: "Failed to disconnect OAuth" },
  ])("reports disconnection failures ($message)", async ({ message, expected }) => {
    if (message === null) vi.mocked(disconnectMcpOAuth).mockRejectedValueOnce(new Error("Network failure"));
    else vi.mocked(disconnectMcpOAuth).mockResolvedValueOnce({ ok: false, error: { code: "INVALID_INPUT", message } });
    render(<EditServerForm server={{ ...serverWithAuthHeader, authType: "oauth", oauthConnected: true }} />);
    fireEvent.click(screen.getByRole("button", { name: /disconnect/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expected));
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("reloads the connector only after successful OAuth disconnection", async () => {
    vi.mocked(disconnectMcpOAuth).mockResolvedValueOnce({ ok: true, value: undefined });
    render(<EditServerForm server={{ ...serverWithAuthHeader, authType: "oauth", oauthConnected: true }} />);
    fireEvent.click(screen.getByRole("button", { name: /disconnect/i }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce());
    expect(toast.success).toHaveBeenCalledWith("OAuth disconnected");
  });
});
