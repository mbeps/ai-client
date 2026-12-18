import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMcpServer } from "@/actions/mcp-servers/create-mcp-server";
import NewMcpServerPage from "@/app/settings/connectors/new/page";
import { ROUTES } from "@/config/routes";

const { Push, LoadServers, SuccessToast, ErrorToast } = vi.hoisted(() => ({
  Push: vi.fn(),
  LoadServers: vi.fn(),
  SuccessToast: vi.fn(),
  ErrorToast: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: Push }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: SuccessToast, error: ErrorToast },
}));
vi.mock("@/actions/mcp-servers/create-mcp-server", () => ({
  createMcpServer: vi.fn(),
}));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (
    Select: (State: { loadMcpServers: typeof LoadServers }) => unknown,
  ) => Select({ loadMcpServers: LoadServers }),
}));
vi.mock("@/components/mcp/public-server-discovery", () => ({
  PublicServerDiscovery: ({ onSuccess }: { onSuccess: () => void }) => (
    <button type="button" onClick={onSuccess}>
      Install public server
    </button>
  ),
}));

describe("New connector page", () => {
  beforeEach(() => vi.resetAllMocks());

  function RenderManual() {
    render(<NewMcpServerPage />, { wrapper: NuqsTestingAdapter });
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Demo server" },
    });
    fireEvent.change(screen.getByLabelText("Endpoint URL"), {
      target: { value: "https://mcp.example.test/mcp" },
    });
  }

  it("creates a manually configured connector and reloads the list before navigating", async () => {
    vi.mocked(createMcpServer).mockResolvedValueOnce({
      ok: true,
      value: {
        id: "server-1",
        userId: "user-1",
        name: "Demo server",
        url: "https://mcp.example.test/mcp",
        authType: "none",
        headers: null,
        oauthClientId: null,
        oauthClientSecret: null,
        oauthScope: null,
        isPublic: false,
        enabled: true,
        autoApprovedTools: [],
        blockedTools: [],
        createdAt: new Date("2026-11-20T10:00:00Z"),
        updatedAt: new Date("2026-11-20T10:00:00Z"),
      },
    });
    LoadServers.mockImplementationOnce(async () =>
      expect(Push).not.toHaveBeenCalled(),
    );
    RenderManual();
    await userEvent.click(screen.getByRole("button", { name: "Add Server" }));
    expect(createMcpServer).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Demo server",
        url: "https://mcp.example.test/mcp",
        authType: "none",
        isPublic: false,
      }),
    );
    expect(LoadServers).toHaveBeenCalledOnce();
    expect(Push).toHaveBeenCalledWith(ROUTES.SETTINGS.CONNECTORS.path);
    expect(SuccessToast).toHaveBeenCalledWith("MCP server added");
  });

  it("returns to connectors after installing a public server", async () => {
    render(
      <NuqsTestingAdapter searchParams="?tab=discover">
        <NewMcpServerPage />
      </NuqsTestingAdapter>,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Install public server" }),
    );
    expect(Push).toHaveBeenCalledWith(ROUTES.SETTINGS.CONNECTORS.path);
    expect(createMcpServer).not.toHaveBeenCalled();
  });

  it.each([
    ["Endpoint rejected", "Endpoint rejected"],
    ["", "Failed to add MCP server"],
  ])(
    "reports a rejected connector (%s) without navigating",
    async (Message, Expected) => {
      vi.mocked(createMcpServer).mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", ref: "test-error", message: Message },
      });
      RenderManual();
      await userEvent.click(screen.getByRole("button", { name: "Add Server" }));
      expect(ErrorToast).toHaveBeenCalledWith(Expected);
      expect(LoadServers).not.toHaveBeenCalled();
      expect(Push).not.toHaveBeenCalled();
    },
  );

  it.each([
    [new Error("Network error"), "Network error"],
    [null, "Failed to add MCP server"],
  ])(
    "reports a transport failure (%s) and allows retry",
    async (Failure, Expected) => {
      vi.mocked(createMcpServer).mockRejectedValueOnce(Failure);
      RenderManual();
      const Submit = screen.getByRole("button", { name: "Add Server" });
      await userEvent.click(Submit);
      expect(ErrorToast).toHaveBeenCalledWith(Expected);
      expect(Submit).toBeEnabled();
      expect(Push).not.toHaveBeenCalled();
    },
  );
});
