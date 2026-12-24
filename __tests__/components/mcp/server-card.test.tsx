import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteMcpServer } from "@/actions/mcp-servers/delete-mcp-server";
import { toggleMcpServer } from "@/actions/mcp-servers/toggle-mcp-server";
import { ServerCard } from "@/components/mcp/server-card";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { McpServer } from "@/types/mcp/mcp-server";

const loadMcpServers = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (
    selector: (state: { loadMcpServers: typeof loadMcpServers }) => unknown,
  ) => selector({ loadMcpServers }),
}));
vi.mock("@/actions/mcp-servers/delete-mcp-server", () => ({
  deleteMcpServer: vi.fn(),
}));
vi.mock("@/actions/mcp-servers/toggle-mcp-server", () => ({
  toggleMcpServer: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const server: McpServer = {
  id: "connector",
  userId: "user",
  name: "Calendar",
  url: "https://example.com/calendar",
  isPublic: false,
  enabled: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};
const failure = (message: string) => ({
  ok: false as const,
  error: { code: "INTERNAL" as const, message, ref: "fixture" },
});
const renderCard = (overrides: Partial<McpServer> = {}) =>
  render(
    <TooltipProvider>
      <ServerCard server={{ ...server, ...overrides }} />
    </TooltipProvider>,
  );

describe("Server card mutations", () => {
  beforeEach(() => vi.resetAllMocks());

  it.each([true, false])(
    "reloads after toggling an enabled=%s server",
    async (enabled) => {
      const user = userEvent.setup();
      const mutation =
        Promise.withResolvers<Awaited<ReturnType<typeof toggleMcpServer>>>();
      vi.mocked(toggleMcpServer).mockReturnValueOnce(mutation.promise);
      renderCard({ enabled, authType: "oauth", oauthConnected: enabled });
      const toggle = screen.getByRole("button", { name: enabled ? "Disable connector" : "Enable connector" });
      expect(
        screen.getByText(enabled ? "OAuth Connected" : "OAuth"),
      ).toBeInTheDocument();
      await user.click(toggle);
      expect(toggle).toBeDisabled();
      expect(toggleMcpServer).toHaveBeenCalledExactlyOnceWith(server.id);
      await act(async () =>
        mutation.resolve({ ok: true, value: { enabled: !enabled } }),
      );
      expect(toggle).toBeEnabled();
      expect(loadMcpServers).toHaveBeenCalledOnce();
      expect(toast.success).toHaveBeenCalledWith(
        enabled ? "Server disabled" : "Server enabled",
      );
    },
  );

  it.each([
    [failure("Connector locked"), false, "Connector locked"],
    [failure(""), false, "Failed to toggle server"],
    [new Error("Connection interrupted"), true, "Failed to toggle server"],
  ])(
    "reports failed toggle mutations (%j)",
    async (outcome, rejected, message) => {
      const user = userEvent.setup();
      if (rejected) vi.mocked(toggleMcpServer).mockRejectedValueOnce(outcome);
      else
        vi.mocked(toggleMcpServer).mockResolvedValueOnce(
          outcome as ReturnType<typeof failure>,
        );
      renderCard();
      const toggle = screen.getByRole("button", { name: "Disable connector" });
      await user.click(toggle);
      expect(toast.error).toHaveBeenCalledWith(message);
      expect(toggle).toBeEnabled();
      expect(loadMcpServers).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    "confirms the correct deletion operation for an installed=%s server",
    async (installed) => {
      const user = userEvent.setup();
      const mutation =
        Promise.withResolvers<Awaited<ReturnType<typeof deleteMcpServer>>>();
      vi.mocked(deleteMcpServer).mockReturnValueOnce(mutation.promise);
      renderCard({ isInstalled: installed, url: "" });
      expect(Boolean(screen.queryByText("Community"))).toBe(installed);
      await user.click(
        screen.getByRole("button", {
          name: installed ? "Uninstall tool" : "Delete server",
        }),
      );
      const dialog = screen.getByRole("alertdialog");
      await user.click(
        within(dialog).getByRole("button", {
          name: installed ? "Uninstall" : "Delete",
          exact: true,
        }),
      );
      expect(deleteMcpServer).toHaveBeenCalledExactlyOnceWith(server.id);
      expect(
        within(dialog).getByRole("button", {
          name: installed ? "Uninstalling..." : "Deleting...",
        }),
      ).toBeDisabled();
      await act(async () => mutation.resolve({ ok: true, value: undefined }));
      expect(loadMcpServers).toHaveBeenCalledOnce();
      expect(toast.success).toHaveBeenCalledWith(
        installed ? "Tool uninstalled" : "Server deleted",
      );
    },
  );

  it.each([
    [false, false, "Delete refused", "Delete refused"],
    [false, false, "", "Failed to delete server"],
    [true, false, "", "Failed to uninstall tool"],
    [false, true, "", "Failed to delete server"],
    [true, true, "", "Failed to uninstall tool"],
  ] as const)(
    "preserves a server on unsuccessful deletion (installed=%s, thrown=%s)",
    async (installed, rejected, error, message) => {
      const user = userEvent.setup();
      if (rejected)
        vi.mocked(deleteMcpServer).mockRejectedValueOnce(
          new Error("Connection interrupted"),
        );
      else vi.mocked(deleteMcpServer).mockResolvedValueOnce(failure(error));
      renderCard({ isInstalled: installed });
      await user.click(
        screen.getByRole("button", {
          name: installed ? "Uninstall tool" : "Delete server",
        }),
      );
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: installed ? "Uninstall" : "Delete",
          exact: true,
        }),
      );
      expect(toast.error).toHaveBeenCalledWith(message);
      expect(loadMcpServers).not.toHaveBeenCalled();
    },
  );
});
