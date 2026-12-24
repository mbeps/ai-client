import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Wrench } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { McpItemList } from "@/components/mcp/mcp-item-list";
import type { DiscoveryResult } from "@/types/components/mcp/mcp-item-list";
import type { McpServer } from "@/types/mcp/mcp-server";

const discover = vi.hoisted(() => vi.fn());
vi.mock("@/actions/mcp/discover-mcp-server-tools", () => ({
  discoverMcpServerTools: discover,
}));

const server = { id: "first" } as McpServer;
const fetchItems = (result: DiscoveryResult) => result.tools;
const key = (item: { name: string }) => item.name;
const renderContent = (item: { name: string }) => <p>{item.name} details</p>;

function List({ currentServer = server }: { currentServer?: McpServer }) {
  return (
    <McpItemList
      server={currentServer}
      icon={Wrench}
      fetchItems={fetchItems}
      getItemKey={key}
      getItemLabel={key}
      itemKind="tool"
      emptyMessage="No tools"
      renderContent={renderContent}
    />
  );
}

describe("McpItemList discovery", () => {
  beforeEach(() => discover.mockReset());

  it("shows an empty state and recovers after a failed discovery", async () => {
    const user = userEvent.setup();
    discover
      .mockResolvedValueOnce({ ok: false, error: { message: "" } })
      .mockResolvedValueOnce({
        ok: true,
        value: { tools: [], resources: [], prompts: [] },
      });
    render(<List />);

    expect(await screen.findByRole("button", { name: "Retry" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No tools")).toBeVisible();
  });

  it.each([
    [new Error("Network unavailable"), "Network unavailable"],
    ["unexpected", "Failed to discover tools"],
  ])("reports discovery exceptions", async (error, message) => {
    discover.mockRejectedValueOnce(error);
    render(<List />);
    expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
  });

  it.each(["resolve", "reject"] as const)(
    "ignores an obsolete request that later %ss",
    async (outcome) => {
      let settle!: (value: unknown) => void;
      const pending = new Promise((resolve, reject) => {
        settle = outcome === "resolve" ? resolve : reject;
      });
      discover
        .mockReturnValueOnce(pending)
        .mockResolvedValueOnce({
          ok: true,
          value: { tools: [{ name: "current" }], resources: [], prompts: [] },
        });
      const { rerender } = render(<List />);
      rerender(<List currentServer={{ id: "second" } as McpServer} />);
      expect(await screen.findByRole("button", { name: "current" })).toBeVisible();
      await act(async () => {
        settle(outcome === "resolve" ? { ok: false, error: { message: "stale" } } : new Error("stale"));
        await pending.catch(() => {});
      });
      expect(screen.getByRole("button", { name: "current" })).toBeVisible();
      expect(screen.queryByText("stale")).not.toBeInTheDocument();
    },
  );
});
