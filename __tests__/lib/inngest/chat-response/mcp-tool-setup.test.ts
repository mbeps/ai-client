import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  setupChatMcpTools,
} from "@/lib/inngest/chat-response/setup-chat-mcp-tools";
import { buildMcpToolPolicyMaps } from "@/lib/inngest/chat-response/build-mcp-tool-policy-maps";

const mockRegisterMcpTools = vi.hoisted(() => vi.fn());

vi.mock("@/lib/chat/register-mcp-tools", () => ({
  registerMcpTools: mockRegisterMcpTools,
}));

describe("mcp-tool-setup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty state without connecting when isToolCallingModel is false", async () => {
    const resNonArray = await setupChatMcpTools(false, null);
    expect(resNonArray.hasExternalMcpTools).toBe(false);
    expect(resNonArray.mcpTools).toEqual({});
    expect(resNonArray.subagentMcpTools).toEqual({});
    await expect(resNonArray.mcpCleanup()).resolves.toBeUndefined();

    const resWithServers = await setupChatMcpTools(false, [
      { id: "srv-1", name: "S1", url: "https://s1.mcp" },
    ]);
    expect(resWithServers.hasExternalMcpTools).toBe(true);
    expect(mockRegisterMcpTools).not.toHaveBeenCalled();
  });

  it("returns empty state when no parent or active subagent servers exist", async () => {
    const res = await setupChatMcpTools(
      true,
      [],
      [],
      [{ id: "srv-sub", name: "Sub", url: "https://sub.mcp" }],
      [{ tools: ["internal:tool:search_knowledge_base"] }],
    );

    expect(mockRegisterMcpTools).not.toHaveBeenCalled();
    expect(res.mcpTools).toEqual({});
    expect(res.subagentMcpTools).toEqual({});
    expect(res.hasExternalMcpTools).toBe(false);
    await expect(res.mcpCleanup()).resolves.toBeUndefined();
  });

  it("connects once per unique server when overlapping between servers and subagentServers", async () => {
    const cleanup = vi.fn(async () => {});
    const toolA = { description: "parent-tool" };
    const toolB = { description: "sub-tool" };

    mockRegisterMcpTools.mockResolvedValueOnce({
      mcpTools: { tool_a: toolA, tool_b: toolB },
      toolSourceMap: { tool_a: "SharedMCP", tool_b: "SharedMCP" },
      toolServerIdMap: { tool_a: "srv-1", tool_b: "srv-1" },
      toolRawNameMap: { tool_a: "tool_a", tool_b: "tool_b" },
      mcpCleanup: cleanup,
    });

    const sharedServer = {
      id: "srv-1",
      name: "SharedMCP",
      url: "https://shared.mcp",
    };

    const res = await setupChatMcpTools(
      true,
      [sharedServer],
      ["srv-1:tool:tool_a"],
      [sharedServer],
      [{ tools: ["srv-1:tool:tool_b"] }],
    );

    expect(mockRegisterMcpTools).toHaveBeenCalledTimes(1);
    expect(mockRegisterMcpTools).toHaveBeenCalledWith(
      [sharedServer],
      ["srv-1:tool:tool_a", "srv-1:tool:tool_b"],
    );
    expect(res.mcpTools).toEqual({ tool_a: toolA });
    expect(res.subagentMcpTools).toEqual({ tool_a: toolA, tool_b: toolB });
    expect(res.hasExternalMcpTools).toBe(true);

    await res.mcpCleanup();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("falls back to the allocated name when the raw-name map is absent", async () => {
    const server = { id: "srv-1", name: "S1", url: "https://s1.mcp" };
    const tool = { description: "search" };
    mockRegisterMcpTools.mockResolvedValueOnce({
      mcpTools: { search: tool },
      toolSourceMap: { search: "S1" },
      toolServerIdMap: { search: "srv-1" },
      mcpCleanup: vi.fn(),
    });

    const result = await setupChatMcpTools(true, [server]);

    expect(result.mcpTools).toEqual({ search: tool });
    expect(result.toolRawNameMap).toEqual({ search: "search" });
  });

  it("deduplicates aliases with the same server and raw tool identity", async () => {
    const server = { id: "srv-1", name: "S1", url: "https://s1.mcp" };
    const first = { description: "first" };
    mockRegisterMcpTools.mockResolvedValueOnce({
      mcpTools: { search: first, search_2: { description: "duplicate" } },
      toolSourceMap: { search: "S1", search_2: "S1" },
      toolServerIdMap: { search: "srv-1", search_2: "srv-1" },
      toolRawNameMap: { search: "search", search_2: "search" },
      mcpCleanup: vi.fn(),
    });

    const result = await setupChatMcpTools(true, [server]);

    expect(result.mcpTools).toEqual({ search: first });
    expect(result.subagentMcpTools).toEqual({ search: first });
  });

  it("passes undefined selectedTools for overlapping server when parent selectedTools is undefined", async () => {
    const cleanup = vi.fn(async () => {});
    const toolA = { description: "a" };
    const toolB = { description: "b" };

    mockRegisterMcpTools.mockResolvedValueOnce({
      mcpTools: { tool_a: toolA, tool_b: toolB },
      toolSourceMap: { tool_a: "S1", tool_b: "S1" },
      toolServerIdMap: { tool_a: "srv-1", tool_b: "srv-1" },
      toolRawNameMap: { tool_a: "tool_a", tool_b: "tool_b" },
      mcpCleanup: cleanup,
    });

    const srv = { id: "srv-1", name: "S1", url: "https://s1.mcp" };
    const res = await setupChatMcpTools(
      true,
      [srv],
      undefined,
      [srv],
      [{ tools: ["S1:tool:tool_b"] }],
    );

    expect(mockRegisterMcpTools).toHaveBeenCalledTimes(1);
    expect(mockRegisterMcpTools).toHaveBeenCalledWith([srv], undefined);
    expect(res.mcpTools).toEqual({ tool_a: toolA, tool_b: toolB });
    expect(res.subagentMcpTools).toEqual({ tool_a: toolA, tool_b: toolB });
  });

  it("connects disjoint parent and subagent servers in parallel and disambiguates collisions", async () => {
    const cleanup1 = vi.fn(async () => {});
    const cleanup2 = vi.fn(async () => {});
    let resolve1!: (val: unknown) => void;
    let resolve2!: (val: unknown) => void;

    mockRegisterMcpTools
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve1 = r;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve2 = r;
          }),
      );

    const srv1 = { id: "srv-1", name: "Server1", url: "https://srv1.mcp" };
    const srv2 = { id: "srv-2", name: "Server2", url: "https://srv2.mcp" };

    const promise = setupChatMcpTools(
      true,
      [srv1],
      ["srv-1:tool:search"],
      [srv2],
      [{ tools: ["srv-2:tool:search", "srv-2:tool:extra"] }],
    );

    await vi.waitFor(() => {
      expect(mockRegisterMcpTools).toHaveBeenCalledTimes(2);
    });

    const parentSearch = { description: "p-search" };
    const subSearch = { description: "s-search" };
    const subExtra = { description: "s-extra" };

    resolve1({
      mcpTools: { search: parentSearch },
      toolSourceMap: { search: "Server1" },
      toolServerIdMap: { search: "srv-1" },
      toolRawNameMap: { search: "search" },
      mcpCleanup: cleanup1,
    });
    resolve2({
      mcpTools: { search: subSearch, extra: subExtra },
      toolSourceMap: { search: "Server2", extra: "Server2" },
      toolServerIdMap: { search: "srv-2", extra: "srv-2" },
      toolRawNameMap: { search: "search", extra: "extra" },
      mcpCleanup: cleanup2,
    });

    const res = await promise;
    expect(res.mcpTools).toEqual({ search: parentSearch });
    expect(res.subagentMcpTools).toEqual({
      search: parentSearch,
      search_2: subSearch,
      extra: subExtra,
    });
    expect(res.toolSourceMap.search_2).toBe("Server2");
    expect(res.toolServerIdMap.search_2).toBe("srv-2");
    expect(res.toolRawNameMap.search_2).toBe("search");

    await res.mcpCleanup();
    expect(cleanup1).toHaveBeenCalledTimes(1);
    expect(cleanup2).toHaveBeenCalledTimes(1);
  });

  it("buildMcpToolPolicyMaps merges autoApprovedTools and blockedTools and skips entries without id", () => {
    const maps = buildMcpToolPolicyMaps(
      [
        { id: "srv-1", autoApprovedTools: ["a"], blockedTools: ["b"] },
        { autoApprovedTools: ["ignored"] },
      ],
      [{ id: "srv-2", autoApprovedTools: ["c"] }],
    );

    expect(maps).toEqual({
      autoApprovedMcpToolsByServer: { "srv-1": ["a"], "srv-2": ["c"] },
      blockedMcpToolsByServer: { "srv-1": ["b"] },
    });
  });

  it("skips duplicate parent tool names and handles anonymous subagent tools and serverName-only collisions", async () => {
    const cleanup1 = vi.fn(async () => {});
    const cleanup2 = vi.fn(async () => {});
    const cleanup3 = vi.fn(async () => {});

    mockRegisterMcpTools
      .mockResolvedValueOnce({
        mcpTools: { shared_tool: { description: "p1" } },
        toolSourceMap: { shared_tool: "Parent1" },
        toolServerIdMap: { shared_tool: "p-1" },
        toolRawNameMap: { shared_tool: "shared_tool" },
        mcpCleanup: cleanup1,
      })
      .mockResolvedValueOnce({
        mcpTools: { shared_tool: { description: "p2-dup" } },
        toolSourceMap: { shared_tool: "Parent2" },
        toolServerIdMap: { shared_tool: "p-2" },
        toolRawNameMap: { shared_tool: "shared_tool" },
        mcpCleanup: cleanup2,
      })
      .mockResolvedValueOnce({
        mcpTools: {
          shared_tool: { description: "sub-same-source" },
          anon_fresh: { description: "anon-fresh" },
          p2_only: { description: "p2-anon-dup" },
        },
        toolSourceMap: { shared_tool: "Parent1" },
        toolServerIdMap: {},
        toolRawNameMap: {
          shared_tool: "shared_tool",
          anon_fresh: "anon_fresh",
          p2_only: "p2_only",
        },
        mcpCleanup: cleanup3,
      });

    const p1 = { id: "p-1", name: "Parent1", url: "https://p1.mcp" };
    const p2 = { id: "p-2", name: "Parent2", url: "https://p2.mcp" };
    const s1 = { id: "s-1", name: "SubAnon", url: "https://s1.mcp" };

    const res = await setupChatMcpTools(
      true,
      [p1, p2],
      undefined,
      [s1],
      [
        {
          tools: [
            "s-1:tool:shared_tool",
            "s-1:tool:anon_fresh",
            "s-1:tool:p2_only",
          ],
        },
      ],
    );

    expect(res.mcpTools).toEqual({
      shared_tool: { description: "p1" },
      shared_tool_2: { description: "p2-dup" },
    });
    expect(res.subagentMcpTools).toEqual({
      shared_tool: { description: "p1" },
      shared_tool_2: { description: "p2-dup" },
      shared_tool_3: { description: "sub-same-source" },
      anon_fresh: { description: "anon-fresh" },
      p2_only: { description: "p2-anon-dup" },
    });

    // Also cover colliding anonymous subagent tool without serverId/serverName
    mockRegisterMcpTools
      .mockResolvedValueOnce({
        mcpTools: { shared_tool: { description: "p1" } },
        toolSourceMap: { shared_tool: "Parent1" },
        toolServerIdMap: { shared_tool: "p-1" },
        toolRawNameMap: { shared_tool: "shared_tool" },
        mcpCleanup: cleanup1,
      })
      .mockResolvedValueOnce({
        mcpTools: { shared_tool: { description: "sub-anon-collision" } },
        toolSourceMap: {},
        toolServerIdMap: {},
        toolRawNameMap: { shared_tool: "shared_tool" },
        mcpCleanup: cleanup3,
      });

    const res2 = await setupChatMcpTools(
      true,
      [p1],
      undefined,
      [s1],
      [{ tools: ["s-1:tool:shared_tool"] }],
    );

    expect(res2.subagentMcpTools).toEqual({
      shared_tool: { description: "p1" },
      shared_tool_2: { description: "sub-anon-collision" },
    });
  });
});
