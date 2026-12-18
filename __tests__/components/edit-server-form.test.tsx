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
    };
    render(<EditServerForm server={noAuthServer} />);
    expect(
      screen.queryByRole("button", { name: /advanced settings/i }),
    ).toBeNull();
    expect(screen.queryByLabelText(/api key/i)).toBeNull();
  });

  it("shows an empty URL field if a legacy server has no URL", () => {
    render(
      <EditServerForm server={{ ...serverWithAuthHeader, url: undefined }} />,
    );
    expect(screen.getByRole("textbox", { name: /url/i })).toHaveValue("");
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

  it.each([
    [false, "Failed to update server"],
    [true, "Failed to update configuration"],
  ])(
    "reports save failure without refreshing (installed=%s)",
    async (isInstalled, message) => {
      const action = isInstalled
        ? updateInstalledServerHeaders
        : updateMcpServer;
      vi.mocked(action).mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "" },
      });
      render(
        <EditServerForm server={{ ...serverWithAuthHeader, isInstalled }} />,
      );
      fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
      expect(mockLoadMcpServers).not.toHaveBeenCalled();
      expect(mockRefresh).not.toHaveBeenCalled();
    },
  );

  it.each([
    [false, "Failed to update server"],
    [true, "Failed to update headers"],
  ])("reports rejected saves (installed=%s)", async (isInstalled, message) => {
    const action = isInstalled ? updateInstalledServerHeaders : updateMcpServer;
    vi.mocked(action).mockRejectedValueOnce(new Error("Disconnected"));
    render(
      <EditServerForm server={{ ...serverWithAuthHeader, isInstalled }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("refreshes connector state when OAuth is already authorized", async () => {
    vi.mocked(initiateMcpOAuth).mockResolvedValueOnce({
      ok: true,
      value: { alreadyAuthorized: true },
    });
    render(
      <EditServerForm
        server={{
          ...serverWithAuthHeader,
          authType: "oauth",
          oauthConnected: false,
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /connect account/i }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce());
    expect(initiateMcpOAuth).toHaveBeenCalledWith({ serverId: "srv-1" });
    expect(toast.success).toHaveBeenCalledWith("OAuth already authorized");
    expect(mockLoadMcpServers).toHaveBeenCalledOnce();
  });

  it("navigates to the OAuth authorization URL and stays put when none is returned", async () => {
    // A same-document fragment exercises location.href without leaving jsdom.
    const initialUrl = window.location.href;
    vi.mocked(initiateMcpOAuth)
      .mockResolvedValueOnce({ ok: true, value: { alreadyAuthorized: false } })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          alreadyAuthorized: false,
          authorizationUrl: "#oauth-authorization",
        },
      });
    render(
      <EditServerForm
        server={{
          ...serverWithAuthHeader,
          authType: "oauth",
          oauthConnected: false,
        }}
      />,
    );
    const button = screen.getByRole("button", { name: /connect account/i });
    try {
      fireEvent.click(button);
      await waitFor(() => expect(button).toBeEnabled());
      expect(window.location.href).toBe(initialUrl);
      fireEvent.click(button);
      await waitFor(() =>
        expect(window.location.hash).toBe("#oauth-authorization"),
      );
      expect(initiateMcpOAuth).toHaveBeenCalledTimes(2);
      expect(mockRefresh).not.toHaveBeenCalled();
    } finally {
      window.history.replaceState(null, "", initialUrl);
    }
  });

  it("refreshes connector state after disconnecting OAuth", async () => {
    vi.mocked(disconnectMcpOAuth).mockResolvedValueOnce({
      ok: true,
      value: undefined,
    });
    render(
      <EditServerForm
        server={{
          ...serverWithAuthHeader,
          authType: "oauth",
          oauthConnected: true,
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /disconnect/i }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce());
    expect(disconnectMcpOAuth).toHaveBeenCalledWith({ serverId: "srv-1" });
    expect(toast.success).toHaveBeenCalledWith("OAuth disconnected");
  });

  it.each([
    [
      false,
      "connect account",
      "Failed to initiate OAuth",
      "Failed to initiate OAuth authorization",
    ],
    [
      true,
      "disconnect",
      "Failed to disconnect OAuth",
      "Failed to disconnect OAuth",
    ],
  ])(
    "handles returned and rejected OAuth errors (connected=%s)",
    async (oauthConnected, label, fallback, rejected) => {
      const action = oauthConnected ? disconnectMcpOAuth : initiateMcpOAuth;
      vi.mocked(action)
        .mockResolvedValueOnce({
          ok: false,
          error: { code: "INTERNAL", message: "Service unavailable" },
        })
        .mockResolvedValueOnce({
          ok: false,
          error: { code: "INTERNAL", message: "" },
        })
        .mockRejectedValueOnce(new Error("Connection lost"));
      render(
        <EditServerForm
          server={{
            ...serverWithAuthHeader,
            authType: "oauth",
            oauthConnected,
          }}
        />,
      );
      for (const message of ["Service unavailable", fallback, rejected]) {
        const button = screen.getByRole("button", {
          name: new RegExp(label, "i"),
        });
        fireEvent.click(button);
        await waitFor(() =>
          expect(toast.error).toHaveBeenLastCalledWith(message),
        );
        await waitFor(() => expect(button).toBeEnabled());
      }
      expect(action).toHaveBeenCalledTimes(3);
      expect(mockRefresh).not.toHaveBeenCalled();
    },
  );
});
