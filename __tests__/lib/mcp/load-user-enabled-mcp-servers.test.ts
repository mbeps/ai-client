import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockFrom, mockInnerJoin, mockWhere } = vi.hoisted(() => {
  const mockWhere = vi.fn();
  const mockInnerJoin = vi.fn(() => ({ where: mockWhere }));
  const mockFrom = vi.fn(() => ({
    where: mockWhere,
    innerJoin: mockInnerJoin,
  }));
  const mockSelect = vi.fn(() => ({ from: mockFrom }));
  return { mockSelect, mockFrom, mockInnerJoin, mockWhere };
});

vi.mock("@/drizzle/db", () => ({
  db: { select: mockSelect },
}));

import { loadUserEnabledMcpServers } from "@/lib/mcp/load-user-enabled-mcp-servers";

describe("loadUserEnabledMcpServers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads personal and installed enabled public MCP servers and preserves blockedTools and autoApprovedTools", async () => {
    mockWhere
      .mockResolvedValueOnce([
        {
          id: "srv-personal",
          name: "Personal MCP",
          url: "https://personal.example.com/mcp",
          headers: null,
          authType: "none",
          oauthClientId: null,
          oauthClientSecret: null,
          oauthScope: null,
          autoApprovedTools: ["safe_tool"],
          blockedTools: ["danger_tool"],
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "srv-installed",
          name: "Public MCP",
          url: "https://public.example.com/mcp",
          headers: null,
          authType: "oauth",
          oauthClientId: "client-1",
          oauthClientSecret: null,
          oauthScope: "read",
          autoApprovedTools: ["pub_safe"],
          blockedTools: ["pub_blocked"],
        },
      ]);

    const servers = await loadUserEnabledMcpServers("user-1");

    expect(servers).toHaveLength(2);
    expect(servers[0]).toMatchObject({
      id: "srv-personal",
      name: "Personal MCP",
      userId: "user-1",
      autoApprovedTools: ["safe_tool"],
      blockedTools: ["danger_tool"],
    });
    expect(servers[1]).toMatchObject({
      id: "srv-installed",
      name: "Public MCP",
      userId: "user-1",
      autoApprovedTools: ["pub_safe"],
      blockedTools: ["pub_blocked"],
    });
  });

  it("returns empty array when no personal or installed servers are enabled", async () => {
    mockWhere.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const servers = await loadUserEnabledMcpServers("user-1");

    expect(servers).toEqual([]);
  });
});
