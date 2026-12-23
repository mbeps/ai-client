import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockListMemories } = vi.hoisted(() => ({
  mockListMemories: vi.fn(),
}));

vi.mock("@/actions/memories/list-memories", () => ({
  listMemories: () => mockListMemories(),
}));

import { useAppStore } from "@/lib/store/use-app-store";

describe("EntitySlice Memory State", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads memories into store using loadMemories preserving projectId", async () => {
    const now = new Date();
    const mockMemories = [
      {
        id: "mem-1",
        userId: "user-1",
        projectId: null,
        content: "Prefers TypeScript",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "mem-2",
        userId: "user-1",
        projectId: "proj-1",
        content: "Uses Drizzle ORM",
        createdAt: now,
        updatedAt: now,
      },
    ];

    mockListMemories.mockResolvedValue(mockMemories);

    await useAppStore.getState().loadMemories();

    expect(useAppStore.getState().memories).toEqual(mockMemories);
    expect(useAppStore.getState().loadError).toBeNull();
  });

  it("optimistically adds, updates, and deletes memory in store", () => {
    const mem = {
      id: "mem-test",
      userId: "user-1",
      projectId: null,
      content: "Initial content",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    useAppStore.getState().addMemory(mem);
    expect(
      useAppStore.getState().memories.find((m) => m.id === "mem-test"),
    ).toBeDefined();

    useAppStore.getState().updateMemory({
      ...mem,
      content: "Updated content",
    });
    expect(
      useAppStore.getState().memories.find((m) => m.id === "mem-test")?.content,
    ).toBe("Updated content");

    useAppStore.getState().removeMemories(["mem-test"]);
    expect(
      useAppStore.getState().memories.find((m) => m.id === "mem-test"),
    ).toBeUndefined();

    // Test removeMemories with multiple items
    const mem1 = { ...mem, id: "m-1" };
    const mem2 = { ...mem, id: "m-2" };
    useAppStore.getState().addMemory(mem1);
    useAppStore.getState().addMemory(mem2);
    expect(useAppStore.getState().memories.length).toBeGreaterThanOrEqual(2);

    useAppStore.getState().removeMemories(["m-1", "m-2"]);
    expect(useAppStore.getState().memories.find((m) => m.id === "m-1")).toBeUndefined();
    expect(useAppStore.getState().memories.find((m) => m.id === "m-2")).toBeUndefined();
  });

  it("moves updated memory to the front of state.memories to match updatedAt descending order", () => {
    const older = {
      id: "mem-older",
      userId: "user-1",
      projectId: null,
      content: "Older",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    };
    const newer = {
      id: "mem-newer",
      userId: "user-1",
      projectId: null,
      content: "Newer",
      createdAt: new Date("2026-01-02"),
      updatedAt: new Date("2026-01-02"),
    };

    useAppStore.setState({ memories: [newer, older] });
    useAppStore.getState().updateMemory({
      ...older,
      content: "Older updated",
      updatedAt: new Date("2026-01-03"),
    });

    expect(useAppStore.getState().memories.map((m) => m.id)).toEqual([
      "mem-older",
      "mem-newer",
    ]);
  });

  it("updates userSettings state using updateUserSettingsState", () => {
    useAppStore.setState({
      userSettings: {
        id: "settings-1",
        userId: "user-1",
        globalSystemPrompt: null,
        memoryEnabled: true,
        defaultAutoApprove: false,
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
        defaultKbModelId: null,
        internalToolApprovals: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    useAppStore.getState().updateUserSettingsState({ memoryEnabled: false });
    expect(useAppStore.getState().userSettings?.memoryEnabled).toBe(false);

    useAppStore.getState().updateUserSettingsState({ memoryEnabled: true });
    expect(useAppStore.getState().userSettings?.memoryEnabled).toBe(true);
  });
});

