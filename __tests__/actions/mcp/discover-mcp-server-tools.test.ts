import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  resolve: vi.fn(),
  toConfig: vi.fn(),
  discover: vi.fn(),
}));

vi.mock("@/lib/auth/require-session", () => ({ requireSession: mocks.requireSession }));
vi.mock("@/lib/mcp/resolve-effective-mcp-server", () => ({ resolveEffectiveMcpServerRow: mocks.resolve }));
vi.mock("@/lib/mcp/mcp-server-row-to-config", () => ({ mcpServerRowToConfig: mocks.toConfig }));
vi.mock("@/lib/mcp/discover-tools-and-resources", () => ({ discoverToolsAndResources: mocks.discover }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ error: vi.fn() }) }));

import { discoverMcpServerTools } from "@/actions/mcp/discover-mcp-server-tools";

const serverId = "11111111-1111-4111-8111-111111111111";

describe("discoverMcpServerTools", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("rejects an invalid server ID without looking up a server", async () => {
    expect(await discoverMcpServerTools("invalid")).toEqual({
      ok: false, error: { code: "INVALID_INPUT", message: "Invalid MCP server ID" },
    });
    expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it("returns empty results for a disabled server", async () => {
    mocks.resolve.mockResolvedValue({ ok: false, reason: "disabled" });
    expect(await discoverMcpServerTools(serverId)).toEqual({
      ok: true, value: { tools: [], resources: [], prompts: [] },
    });
    expect(mocks.discover).not.toHaveBeenCalled();
  });

  it("returns not found for an inaccessible server", async () => {
    mocks.resolve.mockResolvedValue({ ok: false, reason: "not_found" });
    expect(await discoverMcpServerTools(serverId)).toEqual({
      ok: false, error: { code: "NOT_FOUND", message: "Not Found" },
    });
  });

  it("discovers using the effective server configuration", async () => {
    const row = { id: serverId };
    const config = { id: serverId, url: "https://example.com" };
    const discovered = { tools: [{ name: "tool" }], resources: [], prompts: [] };
    mocks.resolve.mockResolvedValue({ ok: true, row });
    mocks.toConfig.mockReturnValue(config);
    mocks.discover.mockResolvedValue(discovered);
    expect(await discoverMcpServerTools(serverId)).toEqual({ ok: true, value: discovered });
    expect(mocks.resolve).toHaveBeenCalledWith(serverId, "user-1");
    expect(mocks.toConfig).toHaveBeenCalledWith(row, "user-1");
    expect(mocks.discover).toHaveBeenCalledWith(config);
  });
});
