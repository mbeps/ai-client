import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUserSettingsByUserId } = vi.hoisted(() => ({
  mockGetUserSettingsByUserId: vi.fn(),
}));

vi.mock("@/lib/user/get-user-settings-by-id", () => ({
  getUserSettingsByUserId: mockGetUserSettingsByUserId,
}));

import { resolveUserToolPolicies } from "@/lib/chat/resolve-user-tool-policies";

describe("resolveUserToolPolicies", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reuses pre-loaded userSettings without querying the database", async () => {
    const result = await resolveUserToolPolicies({
      userId: "user-1",
      userSettings: {
        internalToolApprovals: JSON.stringify({
          manage_artifact: "block",
          search_knowledge_base: "ask",
        }),
      },
      servers: [
        {
          id: "srv-1",
          autoApprovedTools: ["read_item"],
          blockedTools: ["delete_item"],
        },
      ],
      subagentServers: [
        {
          id: "srv-1",
          blockedTools: ["drop_db"],
        },
      ],
    });

    expect(mockGetUserSettingsByUserId).not.toHaveBeenCalled();
    expect(result).toEqual({
      internalToolOverrides: {
        manage_artifact: "block",
        search_knowledge_base: "ask",
      },
      autoApprovedMcpToolsByServer: { "srv-1": ["read_item"] },
      blockedMcpToolsByServer: { "srv-1": ["drop_db"] },
    });
  });

  it("loads userSettings when not pre-loaded and handles null settings", async () => {
    mockGetUserSettingsByUserId.mockResolvedValueOnce(null);

    const result = await resolveUserToolPolicies({
      userId: "user-2",
    });

    expect(mockGetUserSettingsByUserId).toHaveBeenCalledWith("user-2");
    expect(result).toEqual({
      internalToolOverrides: {},
      autoApprovedMcpToolsByServer: {},
      blockedMcpToolsByServer: {},
    });
  });

  it("respects explicit null userSettings without querying the database", async () => {
    const result = await resolveUserToolPolicies({
      userId: "user-3",
      userSettings: null,
    });

    expect(mockGetUserSettingsByUserId).not.toHaveBeenCalled();
    expect(result.internalToolOverrides).toEqual({});
  });
});
