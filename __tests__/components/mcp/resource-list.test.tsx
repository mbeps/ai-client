import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { discoverMcpServerTools } from "@/actions/mcp/discover-mcp-server-tools";
import { ResourceList } from "@/components/mcp/resource-list";
import type { McpServer } from "@/types/mcp/mcp-server";

vi.mock("@/actions/mcp/discover-mcp-server-tools", () => ({
  discoverMcpServerTools: vi.fn(),
}));
const server: McpServer = {
  id: "fixture",
  userId: "user",
  name: "Example",
  enabled: true,
  isPublic: false,
  url: "https://example.com",
  createdAt: new Date(),
  updatedAt: new Date(),
};
const discovery = (
  resources: Array<{
    uri: string;
    name: string;
    description?: string;
    mimeType?: string;
  }>,
) => ({ ok: true as const, value: { resources, tools: [], prompts: [] } });

describe("MCP resource discovery", () => {
  it("lists resource details and omits missing optional metadata", async () => {
    vi.mocked(discoverMcpServerTools).mockResolvedValueOnce(
      discovery([
        {
          uri: "test://summary",
          name: "Summary",
          description: "Quarterly totals",
          mimeType: "text/plain",
        },
        { uri: "test://minimal", name: "Minimal" },
      ]),
    );
    const user = userEvent.setup();
    render(<ResourceList server={server} />);
    await user.click(await screen.findByRole("button", { name: "Summary" }));
    expect(screen.getByText("test://summary")).toBeInTheDocument();
    expect(screen.getByText("Quarterly totals")).toBeInTheDocument();
    expect(screen.getByText("text/plain")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Minimal" }));
    expect(screen.getByText("test://minimal")).toBeInTheDocument();
    expect(screen.queryByText("Quarterly totals")).not.toBeInTheDocument();
  });

  it.each([
    [
      false,
      { ok: false, error: { code: "INTERNAL", message: "", ref: "fixture" } },
      "Failed to discover resources",
    ],
    [
      false,
      {
        ok: false,
        error: { code: "INTERNAL", message: "Unavailable", ref: "fixture" },
      },
      "Unavailable",
    ],
    [true, new Error("Interrupted"), "Interrupted"],
    [true, "interrupted", "Failed to discover resources"],
  ])(
    "shows a discovery error and can retry (thrown=%s)",
    async (thrown, response, message) => {
      const discover = vi.mocked(discoverMcpServerTools);
      if (thrown) discover.mockRejectedValueOnce(response);
      else
        discover.mockResolvedValueOnce(
          response as Awaited<ReturnType<typeof discoverMcpServerTools>>,
        );
      discover.mockResolvedValueOnce(discovery([]));
      const user = userEvent.setup();
      render(<ResourceList server={server} />);
      const retry = await screen.findByRole("button", { name: "Retry" });
      expect(screen.getAllByText(message).length).toBeGreaterThan(0);
      await user.click(retry);
      expect(
        await screen.findByText("No resources discovered from this server."),
      ).toBeInTheDocument();
    },
  );

  it.each([true, false])(
    "discards a response that arrives after changing connectors (resolved=%s)",
    async (resolved) => {
      const first =
        Promise.withResolvers<
          Awaited<ReturnType<typeof discoverMcpServerTools>>
        >();
      vi.mocked(discoverMcpServerTools)
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(
          discovery([{ uri: "test://fresh", name: "Fresh" }]),
        );
      const { rerender } = render(<ResourceList server={server} />);
      rerender(<ResourceList server={{ ...server, id: "fresh" }} />);
      expect(
        await screen.findByRole("button", { name: "Fresh" }),
      ).toBeInTheDocument();
      await act(async () => {
        if (resolved)
          first.resolve(discovery([{ uri: "test://stale", name: "Stale" }]));
        else first.reject(new Error("Stale error"));
      });
      expect(screen.queryByText("Stale")).not.toBeInTheDocument();
      expect(screen.queryByText("Stale error")).not.toBeInTheDocument();
    },
  );
});
