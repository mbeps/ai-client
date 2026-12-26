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

  it("converts AppException and ProviderKeyCorruptedError and rethrows unexpected errors", async () => {
    const { AppException } = await import("@/lib/error/app-exception");
    const { ERROR_CODE } = await import("@/lib/error/error-code");
    const { ProviderKeyCorruptedError } = await import(
      "@/lib/error/provider-key-corrupted-error"
    );

    const serverRow = {
      id: SRV_UUID_1,
      userId: "user-1",
      name: "Owned",
      url: "http://localhost:8080/sse",
      transport: "sse",
      authType: "none",
      headers: null,
      enabled: true,
      isPublic: false,
    };
    const mockSelect = () => ({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([serverRow]),
    });
    const mockSelectEmpty = () => ({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    });

    dbMock.select
      .mockReturnValueOnce(mockSelect())
      .mockReturnValueOnce(mockSelectEmpty());
    discoverToolsAndResourcesMock.mockRejectedValueOnce(
      new AppException({ code: ERROR_CODE.FORBIDDEN, message: "Blocked" }),
    );
    expect(await discoverMcpServerTools(SRV_UUID_1)).toEqual({
      ok: false,
      error: { code: ERROR_CODE.FORBIDDEN, message: "Blocked" },
    });

    dbMock.select
      .mockReturnValueOnce(mockSelect())
      .mockReturnValueOnce(mockSelectEmpty());
    discoverToolsAndResourcesMock.mockRejectedValueOnce(
      new ProviderKeyCorruptedError(),
    );
    const corrupt = await discoverMcpServerTools(SRV_UUID_1);
    expect(corrupt.ok).toBe(false);
    if (!corrupt.ok) expect(corrupt.error.code).toBe(ERROR_CODE.PROVIDER_KEY_CORRUPTED);

    dbMock.select
      .mockReturnValueOnce(mockSelect())
      .mockReturnValueOnce(mockSelectEmpty());
    discoverToolsAndResourcesMock.mockRejectedValueOnce(new Error("boom"));
    const unexpected = await discoverMcpServerTools(SRV_UUID_1);
    expect(unexpected.ok).toBe(false);
    if (!unexpected.ok) expect(unexpected.error.code).toBe(ERROR_CODE.INTERNAL);
  });
});
