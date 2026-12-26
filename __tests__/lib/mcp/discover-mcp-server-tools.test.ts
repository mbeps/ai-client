import { beforeEach, describe, expect, it, vi } from "vitest";

const requireSessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: requireSessionMock,
}));

const dbMock = vi.hoisted(() => ({
  select: vi.fn(),
}));
vi.mock("@/drizzle/db", () => ({ db: dbMock }));

const discoverToolsAndResourcesMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/discover-tools-and-resources", () => ({
  discoverToolsAndResources: discoverToolsAndResourcesMock,
}));

import { discoverMcpServerTools } from "@/actions/mcp/discover-mcp-server-tools";
import { encrypt } from "@/lib/encryption/encrypt";

const SRV_UUID_1 = "11111111-1111-4111-8111-111111111111";
const SRV_UUID_DISABLED = "22222222-2222-4222-8222-222222222222";
const SRV_UUID_PUB = "33333333-3333-4333-8333-333333333333";

describe("discoverMcpServerTools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSessionMock.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("returns INVALID_INPUT when serverId is not a valid UUID", async () => {
    const res = await discoverMcpServerTools("not-a-uuid");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
  });

  it("returns NOT_FOUND when server does not exist", async () => {
    const mockSelectServer = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };
    const mockSelectInstall = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };

    dbMock.select
      .mockReturnValueOnce(mockSelectServer)
      .mockReturnValueOnce(mockSelectInstall);

    const res = await discoverMcpServerTools(SRV_UUID_1);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("returns empty tools, resources, and prompts without calling discoverToolsAndResources when server is disabled", async () => {
    const disabledServerRow = {
      id: "srv-disabled",
      userId: "user-1",
      name: "Disabled Server",
      url: "https://example.com/mcp",
      type: "http",
      headers: null,
      enabled: false,
      isPublic: false,
    };

    const mockSelectServer = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([disabledServerRow]),
    };
    const mockSelectInstall = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };

    dbMock.select
      .mockReturnValueOnce(mockSelectServer)
      .mockReturnValueOnce(mockSelectInstall);

    const result = await discoverMcpServerTools(SRV_UUID_DISABLED);
    expect(result).toEqual({
      ok: true,
      value: { tools: [], resources: [], prompts: [] },
    });
    expect(discoverToolsAndResourcesMock).not.toHaveBeenCalled();
  });

  it("discovers tools and resources with server headers when installRow is not present", async () => {
    const serverRow = {
      id: "srv-1",
      userId: "user-1",
      name: "Test Server",
      url: "http://localhost:8080/sse",
      type: "sse",
      headers: encrypt(JSON.stringify({ Authorization: "Bearer server-token" })),
      enabled: true,
      isPublic: false,
    };

    const mockSelectServer = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([serverRow]),
    };
    const mockSelectInstall = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };

    dbMock.select
      .mockReturnValueOnce(mockSelectServer)
      .mockReturnValueOnce(mockSelectInstall);

    const mockDiscovered = {
      tools: [{ name: "t1", description: "d1", inputSchema: {} }],
      resources: [],
      prompts: [],
    };
    discoverToolsAndResourcesMock.mockResolvedValue(mockDiscovered);

    const result = await discoverMcpServerTools(SRV_UUID_1);
    expect(result).toEqual({ ok: true, value: mockDiscovered });
    expect(discoverToolsAndResourcesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "srv-1",
        url: "http://localhost:8080/sse",
      }),
    );
  });

  it("overrides headers with installRow headers when installed by user", async () => {
    const serverRow = {
      id: "srv-pub",
      userId: "other-user",
      name: "Public Server",
      url: "http://localhost:8080/sse",
      type: "sse",
      headers: null,
      enabled: true,
      isPublic: true,
    };
    const installRow = {
      enabled: true,
      headers: encrypt(JSON.stringify({ "X-Custom": "install-header" })),
    };

    const mockSelectServer = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([serverRow]),
    };
    const mockSelectInstall = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([installRow]),
    };

    dbMock.select
      .mockReturnValueOnce(mockSelectServer)
      .mockReturnValueOnce(mockSelectInstall);

    const mockDiscovered = {
      tools: [],
      resources: [],
      prompts: [],
    };
    discoverToolsAndResourcesMock.mockResolvedValue(mockDiscovered);

    const result = await discoverMcpServerTools(SRV_UUID_PUB);
    expect(result).toEqual({ ok: true, value: mockDiscovered });
    expect(discoverToolsAndResourcesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: JSON.stringify({ "X-Custom": "install-header" }),
      }),
    );
  });

  it("throws Not Found when non-owner accesses public server without install", async () => {
    const serverRow = {
      id: "srv-pub-publisher-headers",
      userId: "other-user",
      name: "Public Server With Publisher Secret",
      url: "http://localhost:8080/sse",
      type: "sse",
      headers: JSON.stringify({ Authorization: "Bearer publisher-secret-key" }),
      enabled: true,
      isPublic: true,
    };

    const mockSelectServer = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([serverRow]),
    };
    const mockSelectInstall = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };

    dbMock.select
      .mockReturnValueOnce(mockSelectServer)
      .mockReturnValueOnce(mockSelectInstall);

    const res = await discoverMcpServerTools(SRV_UUID_PUB);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
    expect(discoverToolsAndResourcesMock).not.toHaveBeenCalled();
  });
});
