import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockDeleteMessage,
  mockDeleteChatFile,
  mockUpdateCurrentLeaf,
  mockUpdateMessageMetadata,
  mockRenameChat,
  mockMoveChat,
  mockCreateChat,
  mockForkChat,
  mockDuplicateChat,
  mockDeleteChat,
  mockUpdateChatKnowledgebase,
  mockClearChatTools,
} = vi.hoisted(() => ({
  mockDeleteMessage: vi.fn(),
  mockDeleteChatFile: vi.fn(),
  mockUpdateCurrentLeaf: vi.fn(),
  mockUpdateMessageMetadata: vi.fn(),
  mockRenameChat: vi.fn(),
  mockMoveChat: vi.fn(),
  mockCreateChat: vi.fn(),
  mockForkChat: vi.fn(),
  mockDuplicateChat: vi.fn(),
  mockDeleteChat: vi.fn(),
  mockUpdateChatKnowledgebase: vi.fn(),
  mockClearChatTools: vi.fn(),
}));

vi.mock("@/actions/chats/delete-message", () => ({
  deleteMessage: mockDeleteMessage,
}));
vi.mock("@/actions/chats/delete-chat-file", () => ({
  deleteChatFile: mockDeleteChatFile,
}));
vi.mock("@/actions/chats/update-current-leaf", () => ({
  updateCurrentLeaf: mockUpdateCurrentLeaf,
}));
vi.mock("@/actions/chats/update-message-metadata", () => ({
  updateMessageMetadata: mockUpdateMessageMetadata,
}));
vi.mock("@/actions/chats/rename-chat", () => ({
  renameChat: mockRenameChat,
}));
vi.mock("@/actions/chats/move-chat", () => ({
  moveChat: mockMoveChat,
}));
vi.mock("@/actions/chats/create-chat", () => ({
  createChat: mockCreateChat,
}));
vi.mock("@/actions/chats/fork-chat", () => ({
  forkChat: mockForkChat,
}));
vi.mock("@/actions/chats/duplicate-chat", () => ({
  duplicateChat: mockDuplicateChat,
}));
vi.mock("@/actions/chats/delete-chat", () => ({
  deleteChat: mockDeleteChat,
}));
vi.mock("@/actions/chats/update-chat-knowledgebase", () => ({
  updateChatKnowledgebase: mockUpdateChatKnowledgebase,
}));
vi.mock("@/lib/store/use-chat-tools-store", () => ({
  useChatToolsStore: {
    getState: () => ({
      clearChatTools: mockClearChatTools,
      clearAll: vi.fn(),
    }),
  },
}));

import { clearHydrationState } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";

function seedChat(id = "chat-a") {
  useAppStore.getState().upsertChat({
    id,
    title: "User A Chat",
    userId: "user-a",
    projectId: null,
    assistantId: null,
    knowledgebaseId: null,
    currentLeafId: "m1",
    createdAt: new Date(),
    updatedAt: new Date(),
    messages: {
      m1: {
        id: "m1",
        chatId: id,
        parentId: null,
        childrenIds: [],
        role: "user",
        content: "hi",
        createdAt: new Date(),
      },
    },
  });
}

function advanceEpochOnCall<T>(mockFn: ReturnType<typeof vi.fn>, value: T) {
  mockFn.mockImplementationOnce(async () => {
    clearHydrationState();
    useAppStore.getState().resetChatState();
    return value;
  });
}

function advanceEpochAndReject(
  mockFn: ReturnType<typeof vi.fn>,
  error: Error,
) {
  mockFn.mockImplementationOnce(async () => {
    clearHydrationState();
    useAppStore.getState().resetChatState();
    throw error;
  });
}

describe("chat-slice hydration epoch guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearHydrationState();
    useAppStore.getState().resetChatState();
  });

  it("discards stale commits and rollbacks across all 11 async mutations when session epoch advances", async () => {
    const err = new Error("stale boom");
    const failRes = {
      ok: false as const,
      error: { code: "INTERNAL", message: "fail", ref: "r1" },
    };

    // 1. deleteMessageDb (ok + throw)
    seedChat();
    advanceEpochOnCall(mockDeleteMessage, failRes);
    await useAppStore.getState().deleteMessageDb("chat-a", "m1");
    expect(useAppStore.getState().chats).toEqual({});

    seedChat();
    advanceEpochAndReject(mockDeleteMessage, err);
    await expect(
      useAppStore.getState().deleteMessageDb("chat-a", "m1"),
    ).rejects.toThrow("stale boom");
    expect(useAppStore.getState().chats).toEqual({});

    // 2. deleteChatFileDb (ok + throw)
    seedChat();
    advanceEpochOnCall(mockDeleteChatFile, failRes);
    await useAppStore.getState().deleteChatFileDb("chat-a", {
      messageId: "m1",
      attachmentId: "a1",
    });
    expect(useAppStore.getState().chats).toEqual({});

    seedChat();
    advanceEpochAndReject(mockDeleteChatFile, err);
    await useAppStore.getState().deleteChatFileDb("chat-a", {
      messageId: "m1",
      attachmentId: "a1",
    });
    expect(useAppStore.getState().chats).toEqual({});

    // 3. setCurrentLeafDb (ok + throw)
    seedChat();
    advanceEpochOnCall(mockUpdateCurrentLeaf, failRes);
    await useAppStore.getState().setCurrentLeafDb("chat-a", "m1");
    expect(useAppStore.getState().chats).toEqual({});

    seedChat();
    advanceEpochAndReject(mockUpdateCurrentLeaf, err);
    await useAppStore.getState().setCurrentLeafDb("chat-a", "m1");
    expect(useAppStore.getState().chats).toEqual({});

    // 4. updateMessageMetadataDb (ok + throw)
    seedChat();
    advanceEpochOnCall(mockUpdateMessageMetadata, failRes);
    await useAppStore.getState().updateMessageMetadataDb("chat-a", "m1", "{}");
    expect(useAppStore.getState().chats).toEqual({});

    seedChat();
    advanceEpochAndReject(mockUpdateMessageMetadata, err);
    await useAppStore.getState().updateMessageMetadataDb("chat-a", "m1", "{}");
    expect(useAppStore.getState().chats).toEqual({});

    // 5. renameChatDb (ok + throw)
    seedChat();
    advanceEpochOnCall(mockRenameChat, failRes);
    await useAppStore.getState().renameChatDb("chat-a", "Renamed");
    expect(useAppStore.getState().chats).toEqual({});

    seedChat();
    advanceEpochAndReject(mockRenameChat, err);
    await useAppStore.getState().renameChatDb("chat-a", "Renamed");
    expect(useAppStore.getState().chats).toEqual({});

    // 6. moveChatDb (ok + throw)
    seedChat();
    advanceEpochOnCall(mockMoveChat, failRes);
    await useAppStore.getState().moveChatDb("chat-a", "proj-1");
    expect(useAppStore.getState().chats).toEqual({});

    seedChat();
    advanceEpochAndReject(mockMoveChat, err);
    await useAppStore.getState().moveChatDb("chat-a", "proj-1");
    expect(useAppStore.getState().chats).toEqual({});

    // 7. createChatDb
    advanceEpochOnCall(mockCreateChat, {
      ok: true,
      value: {
        id: "new-chat",
        title: "New",
        userId: "user-a",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        currentLeafId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    const createdId = await useAppStore.getState().createChatDb("New");
    expect(createdId).toMatchObject({ ok: false, error: { code: "UNAUTHORIZED" } });
    expect(useAppStore.getState().chats).toEqual({});

    // 8. forkChatDb
    advanceEpochOnCall(mockForkChat, {
      ok: true,
      value: {
        id: "fork-chat",
        title: "Fork",
        userId: "user-a",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        currentLeafId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    await useAppStore.getState().forkChatDb("chat-a", "m1");
    expect(useAppStore.getState().chats).toEqual({});

    // 9. duplicateChatDb
    advanceEpochOnCall(mockDuplicateChat, {
      ok: true,
      value: {
        id: "dup-chat",
        title: "Dup",
        userId: "user-a",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        currentLeafId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    await useAppStore.getState().duplicateChatDb("chat-a");
    expect(useAppStore.getState().chats).toEqual({});

    // 10. deleteChatDb (ok + throw)
    seedChat();
    advanceEpochOnCall(mockDeleteChat, { ok: true, value: undefined });
    await useAppStore.getState().deleteChatDb("chat-a");
    expect(mockClearChatTools).not.toHaveBeenCalled();
    expect(useAppStore.getState().chats).toEqual({});

    seedChat();
    advanceEpochAndReject(mockDeleteChat, err);
    await useAppStore.getState().deleteChatDb("chat-a");
    expect(useAppStore.getState().chats).toEqual({});

    // 11. setKnowledgebaseDb (ok + throw)
    seedChat();
    advanceEpochOnCall(mockUpdateChatKnowledgebase, failRes);
    await useAppStore.getState().setKnowledgebaseDb("chat-a", "kb-1");
    expect(useAppStore.getState().chats).toEqual({});

    seedChat();
    advanceEpochAndReject(mockUpdateChatKnowledgebase, err);
    await useAppStore.getState().setKnowledgebaseDb("chat-a", "kb-1");
    expect(useAppStore.getState().chats).toEqual({});
  });
});
