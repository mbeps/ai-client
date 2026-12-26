import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const {
  mockRequireSession,
  mockUpdateSet,
  mockUpdateWhere,
  mockUpdateReturning,
  mockSelectFrom,
  mockSelectWhere,
  mockSelectInnerJoin,
  mockSelectLimit,
  mockTransaction,
} = vi.hoisted(() => {
  const mockUpdateReturning = vi.fn();
  const mockUpdateWhere = vi.fn(() => ({ returning: mockUpdateReturning }));
  const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }));
  const mockSelectLimit = vi.fn();
  const mockSelectWhere = vi.fn();
  const mockSelectInnerJoin = vi.fn(() => ({
    where: () => ({ limit: () => ({ for: mockSelectLimit }) }),
  }));
  const mockSelectFrom = vi.fn(() => ({
    where: mockSelectWhere,
    innerJoin: mockSelectInnerJoin,
  }));
  const mockRequireSession = vi.fn();
  const dbRef = {
    update: vi.fn(() => ({ set: mockUpdateSet })),
    select: vi.fn(() => ({ from: mockSelectFrom })),
  };
  const mockTransaction = vi.fn(async (fn: (tx: typeof dbRef) => Promise<unknown>) =>
    fn(dbRef),
  );

  return {
    mockRequireSession,
    mockUpdateSet,
    mockUpdateWhere,
    mockUpdateReturning,
    mockSelectFrom,
    mockSelectWhere,
    mockSelectInnerJoin,
    mockSelectLimit,
    mockTransaction,
  };
});

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: () => mockRequireSession(),
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    update: vi.fn(() => ({ set: mockUpdateSet })),
    select: vi.fn(() => ({ from: mockSelectFrom })),
    transaction: mockTransaction,
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { updateMcpToolApprovals } from "@/actions/mcp-servers/update-mcp-tool-approvals";

const SRV_UUID_1 = "11111111-1111-4111-8111-111111111111";
const SRV_UUID_PUB = "22222222-2222-4222-8222-222222222222";
const SRV_UUID_PUB_SECRET = "33333333-3333-4333-8333-333333333333";
const SRV_UUID_MISSING = "99999999-9999-4999-8999-999999999999";

describe("updateMcpToolApprovals", () => {
  const userId = "user-123";

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: userId } });
    mockUpdateReturning.mockResolvedValue([]);
    mockSelectWhere.mockResolvedValue([]);
    mockSelectLimit.mockResolvedValue([]);
    mockTransaction.mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          update: vi.fn(() => ({ set: mockUpdateSet })),
          select: vi.fn(() => ({ from: mockSelectFrom })),
        }),
    );
  });

  it("rejects invalid serverId UUID", async () => {
    const result = await updateMcpToolApprovals({
      serverId: "not-a-uuid",
      autoApprovedTools: ["search"],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
  });

  it("updates autoApprovedTools on an owned personal server, trimming and deduplicating", async () => {
    const updatedRow = {
      id: SRV_UUID_1,
      userId,
      name: "My Server",
      url: "https://example.com/mcp",
      headers: null,
      authType: "none",
      oauthClientId: null,
      oauthClientSecret: null,
      oauthScope: null,
      enabled: true,
      isPublic: false,
      autoApprovedTools: ["search", "fetch"],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockSelectWhere.mockResolvedValueOnce([{ blockedTools: null }]);
    mockUpdateReturning.mockResolvedValueOnce([updatedRow]);

    const result = await updateMcpToolApprovals({
      serverId: SRV_UUID_1,
      autoApprovedTools: [" search ", "fetch", "search", "", "  "],
    });

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        autoApprovedTools: ["search", "fetch"],
        updatedAt: expect.any(Date),
      }),
    );
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({
        id: SRV_UUID_1,
        autoApprovedTools: ["search", "fetch"],
        isInstalled: false,
      }),
    });
  });

  it("returns NOT_FOUND when personal update races and returns empty", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ blockedTools: [] }]);
    mockUpdateReturning.mockResolvedValueOnce([]);
    mockSelectLimit.mockResolvedValueOnce([]);

    const result = await updateMcpToolApprovals({
      serverId: SRV_UUID_1,
      autoApprovedTools: ["search"],
    });

    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({ code: ERROR_CODE.NOT_FOUND }),
    });
  });

  it("updates autoApprovedTools on an installed public server when not owned", async () => {
    const installRow = {
      id: "inst-1",
      userId,
      serverId: "srv-pub",
      headers: null,
      oauthClientId: null,
      oauthClientSecret: null,
      enabled: true,
      alwaysOn: false,
      autoApprovedTools: ["read_docs"],
      blockedTools: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const sourceServer = {
      id: "srv-pub",
      userId: "owner-1",
      name: "Public Server",
      url: "https://public.example.com/mcp",
      authType: "none",
      oauthScope: null,
      oauthClientId: null,
      oauthClientSecret: null,
    };

    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectLimit.mockResolvedValueOnce([
      { installId: "inst-1", blockedTools: [], source: sourceServer },
    ]);
    mockUpdateReturning.mockResolvedValueOnce([installRow]);

    const result = await updateMcpToolApprovals({
      serverId: SRV_UUID_PUB,
      autoApprovedTools: ["read_docs"],
    });

    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({
        id: "srv-pub",
        name: "Public Server",
        oauthClientSecret: null,
        autoApprovedTools: ["read_docs"],
        isInstalled: true,
        installId: "inst-1",
        isPublic: false,
      }),
    });
  });

  it("redacts publisher and subscriber oauthClientSecret on installed public server responses", async () => {
    const installRow = {
      id: "inst-1",
      userId,
      serverId: "srv-pub-secret",
      headers: null,
      oauthClientId: null,
      oauthClientSecret: null,
      enabled: true,
      alwaysOn: false,
      autoApprovedTools: ["read_docs"],
      blockedTools: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const sourceServer = {
      id: "srv-pub-secret",
      userId: "owner-1",
      name: "Public OAuth Server",
      url: "https://public.example.com/mcp",
      authType: "oauth",
      oauthScope: "read",
      oauthClientId: "pub-client-id",
      oauthClientSecret: "publisher-super-secret",
    };

    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectLimit.mockResolvedValueOnce([
      { installId: "inst-1", blockedTools: [], source: sourceServer },
    ]);
    mockUpdateReturning.mockResolvedValueOnce([installRow]);

    const fromSource = await updateMcpToolApprovals({
      serverId: SRV_UUID_PUB_SECRET,
      autoApprovedTools: ["read_docs"],
    });
    expect(fromSource.ok).toBe(true);
    if (fromSource.ok) {
      expect(fromSource.value.oauthClientId).toBeNull();
      expect(fromSource.value.oauthClientSecret).toBeNull();
    }

    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectLimit.mockResolvedValueOnce([
      {
        installId: "inst-1",
        blockedTools: [],
        source: { ...sourceServer, oauthClientSecret: null },
      },
    ]);
    mockUpdateReturning.mockResolvedValueOnce([
      { ...installRow, oauthClientSecret: "user-secret" },
    ]);

    const fromInstall = await updateMcpToolApprovals({
      serverId: SRV_UUID_PUB_SECRET,
      autoApprovedTools: ["read_docs"],
    });
    expect(fromInstall.ok).toBe(true);
    if (fromInstall.ok) {
      expect(fromInstall.value.oauthClientSecret).toBe("[REDACTED]");
      expect(fromInstall.value.oauthClientSecret).not.toBe("user-secret");
    }
  });

  it("updates blockedTools on an owned personal server and removes blocked tools from autoApprovedTools", async () => {
    const updatedRow = {
      id: SRV_UUID_1,
      userId,
      name: "My Server",
      url: "https://example.com/mcp",
      headers: null,
      authType: "none",
      oauthClientId: null,
      oauthClientSecret: null,
      oauthScope: null,
      enabled: true,
      isPublic: false,
      autoApprovedTools: ["fetch"],
      blockedTools: ["search"],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockSelectWhere.mockResolvedValueOnce([{ blockedTools: [] }]);
    mockUpdateReturning.mockResolvedValueOnce([updatedRow]);

    const result = await updateMcpToolApprovals({
      serverId: SRV_UUID_1,
      autoApprovedTools: ["search", "fetch"],
      blockedTools: [" search ", "search", ""],
    });

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        autoApprovedTools: ["fetch"],
        blockedTools: ["search"],
        updatedAt: expect.any(Date),
      }),
    );
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({
        id: SRV_UUID_1,
        autoApprovedTools: ["fetch"],
        blockedTools: ["search"],
        isInstalled: false,
      }),
    });
  });

  it("strips existing blockedTools when blockedTools is omitted on a personal server", async () => {
    const updatedRow = {
      id: SRV_UUID_1,
      userId,
      name: "My Server",
      url: "https://example.com/mcp",
      headers: null,
      authType: "none",
      oauthClientId: null,
      oauthClientSecret: null,
      oauthScope: null,
      enabled: true,
      isPublic: false,
      autoApprovedTools: ["fetch"],
      blockedTools: ["search"],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockSelectWhere.mockResolvedValueOnce([{ blockedTools: ["search"] }]);
    mockUpdateReturning.mockResolvedValueOnce([updatedRow]);

    const result = await updateMcpToolApprovals({
      serverId: SRV_UUID_1,
      autoApprovedTools: ["search", "fetch"],
    });

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        autoApprovedTools: ["fetch"],
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("strips existing blockedTools when blockedTools is omitted on an installed server", async () => {
    const installRow = {
      id: "inst-1",
      userId,
      serverId: "srv-pub",
      headers: null,
      oauthClientId: null,
      oauthClientSecret: null,
      enabled: true,
      alwaysOn: false,
      autoApprovedTools: ["fetch"],
      blockedTools: ["search"],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const sourceServer = {
      id: "srv-pub",
      userId: "owner-1",
      name: "Public Server",
      url: "https://public.example.com/mcp",
      authType: "none",
      oauthScope: null,
      oauthClientId: null,
      oauthClientSecret: null,
    };
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectLimit.mockResolvedValueOnce([
      { installId: "inst-1", blockedTools: ["search"], source: sourceServer },
    ]);
    mockUpdateReturning.mockResolvedValueOnce([installRow]);

    const result = await updateMcpToolApprovals({
      serverId: SRV_UUID_PUB,
      autoApprovedTools: ["search", "fetch"],
    });

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        autoApprovedTools: ["fetch"],
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("returns NOT_FOUND without mutating install when source server is private or missing", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectLimit.mockResolvedValueOnce([]);

    const result = await updateMcpToolApprovals({
      serverId: SRV_UUID_MISSING,
      autoApprovedTools: ["tool_a"],
    });

    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: ERROR_CODE.NOT_FOUND,
      }),
    });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND if installation update races and returns empty", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectLimit.mockResolvedValueOnce([
      {
        installId: "inst-1",
        blockedTools: null,
        source: {
          id: "srv-pub",
          userId: "owner-1",
          name: "Public Server",
          url: "https://public.example.com/mcp",
        },
      },
    ]);
    mockUpdateReturning.mockResolvedValueOnce([]);

    const result = await updateMcpToolApprovals({
      serverId: SRV_UUID_MISSING,
      autoApprovedTools: ["tool_a"],
    });

    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: ERROR_CODE.NOT_FOUND,
      }),
    });
  });
});
