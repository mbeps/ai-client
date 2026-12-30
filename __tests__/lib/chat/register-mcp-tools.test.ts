import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetMcpTools, mockLoggerWarn } = vi.hoisted(() => ({
  mockGetMcpTools: vi.fn(),
  mockLoggerWarn: vi.fn(),
}));

vi.mock("@/lib/mcp/get-mcp-tools", () => ({
  getMcpTools: mockGetMcpTools,
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: mockLoggerWarn,
    error: vi.fn(),
    debug: vi.fn(),
  }),
  logger: {
    info: vi.fn(),
    warn: mockLoggerWarn,
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import { registerMcpTools } from "@/lib/chat/register-mcp-tools";

describe("registerMcpTools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty maps and no-op cleanup when scopedServers is empty", async () => {
    const result = await registerMcpTools([], ["a:tool:foo"]);
    expect(mockGetMcpTools).not.toHaveBeenCalled();
    expect(result.mcpTools).toEqual({});
    expect(result.toolSourceMap).toEqual({});
    expect(result.toolServerIdMap).toEqual({});
    expect(result.toolRawNameMap).toEqual({});
    await expect(result.mcpCleanup()).resolves.toBeUndefined();
  });

  it("forwards scopedServers and selectedTools to getMcpTools and sanitises tool names", async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    mockGetMcpTools.mockResolvedValueOnce({
      tools: {
        "bad tool name!": { id: "t1" },
        valid_tool: { id: "t2" },
      },
      toolSourceMap: {
        "bad tool name!": "srv-a",
        valid_tool: "srv-a",
      },
      toolServerIdMap: {
        "bad tool name!": "a",
        valid_tool: "a",
      },
      toolRawNameMap: {
        "bad tool name!": "bad tool name!",
        valid_tool: "valid_tool",
      },
      cleanup,
    });

    const servers = [{ id: "a", name: "srv-a", url: "http://x" } as any];
    const result = await registerMcpTools(servers, ["a:tool:valid_tool"]);

    expect(mockGetMcpTools).toHaveBeenCalledWith(servers, ["a:tool:valid_tool"]);
    expect(Object.keys(result.mcpTools)).toContain("valid_tool");
    expect(result.toolSourceMap.valid_tool).toBe("srv-a");
    expect(result.toolServerIdMap.valid_tool).toBe("a");
    expect(result.toolRawNameMap).toBeDefined();
    await result.mcpCleanup();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("logs warning and returns empty maps when getMcpTools throws Error or non-Error", async () => {
    mockGetMcpTools.mockRejectedValueOnce(new Error("connect failed"));
    const res1 = await registerMcpTools([{ id: "a", name: "srv-a", url: "http://x" } as any]);
    expect(res1.mcpTools).toEqual({});
    await expect(res1.mcpCleanup()).resolves.toBeUndefined();
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      "Failed to load MCP tools: {error}",
      { error: "connect failed" },
    );

    mockGetMcpTools.mockRejectedValueOnce("string failure");
    const res2 = await registerMcpTools([{ id: "a", name: "srv-a", url: "http://x" } as any]);
    expect(res2.mcpTools).toEqual({});
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      "Failed to load MCP tools: {error}",
      { error: "string failure" },
    );
  });
});
