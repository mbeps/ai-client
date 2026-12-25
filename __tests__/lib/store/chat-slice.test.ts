import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";

// ─── Safety-net mocks: prevent env/db/auth from loading ───────────────────
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));
vi.mock("@/drizzle/db", () => ({ db: {} }));
vi.mock("@/lib/auth/auth", () => ({ auth: {} }));

// ─── Mock all server actions ───────────────────────────────────────────────
vi.mock("@/actions/chats/create-chat", () => ({
  createChat: vi.fn(),
}));
vi.mock("@/actions/chats/list-shared-chats", () => ({
  listSharedChats: vi.fn(),
}));
vi.mock("@/actions/chats/delete-chat", () => ({
  deleteChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/actions/chats/fork-chat", () => ({
  forkChat: vi.fn(),
}));
vi.mock("@/actions/chats/duplicate-chat", () => ({
  duplicateChat: vi.fn(),
}));
vi.mock("@/actions/chats/rename-chat", () => ({
  renameChat: vi.fn(),
}));
vi.mock("@/actions/chats/move-chat", () => ({
  moveChat: vi.fn(),
}));
vi.mock("@/actions/chats/delete-message", () => ({
  deleteMessage: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/actions/chats/delete-chat-file", () => ({
  deleteChatFile: vi.fn().mockResolvedValue({ ok: true, value: { freedBytes: 100 } }),
}));
vi.mock("@/actions/chats/update-current-leaf", () => ({
  updateCurrentLeaf: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/actions/chats/update-message-metadata", () => ({
  updateMessageMetadata: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/actions/chats/update-chat-knowledgebase", () => ({
  updateChatKnowledgebase: vi.fn().mockResolvedValue(undefined),
}));
// Entity slice stubs (needed because useAppStore loads all slices)
vi.mock("@/actions/projects/list-projects", () => ({
  listProjects: vi.fn(),
}));
vi.mock("@/actions/agents/list-agents", () => ({
  listAgents: vi.fn(),
}));
vi.mock("@/actions/prompts/list-prompts", () => ({ listPrompts: vi.fn() }));
vi.mock("@/actions/mcp-servers/list-mcp-servers", () => ({
  listMcpServers: vi.fn(),
}));

// ─── Import mocked modules for per-test configuration ─────────────────────
import { createChat as createChatAction } from "@/actions/chats/create-chat";
import { listSharedChats as listSharedChatsAction } from "@/actions/chats/list-shared-chats";
import { deleteChat as deleteChatAction } from "@/actions/chats/delete-chat";
import { deleteMessage as deleteMessageAction } from "@/actions/chats/delete-message";
import { moveChat as moveChatAction } from "@/actions/chats/move-chat";
import { renameChat as renameChatAction } from "@/actions/chats/rename-chat";
import { updateChatKnowledgebase as updateChatKnowledgebaseAction } from "@/actions/chats/update-chat-knowledgebase";
import { updateCurrentLeaf as updateCurrentLeafAction } from "@/actions/chats/update-current-leaf";
import { updateMessageMetadata as updateMessageMetadataAction } from "@/actions/chats/update-message-metadata";

// ─── Helpers ───────────────────────────────────────────────────────────────
const RESET_STATE = {
  chats: {} as Record<string, Chat>,
  projects: [],
  agents: [],
  prompts: [],
  knowledgebases: [],
  mcpServers: [],
};

const makeAttachment = (id: string) => ({
  id,
  type: "image" as const,
  name: "photo.png",
  mimeType: "image/png",
  sizeBytes: 1024,
  dataUrl: "",
  key: `uploads/${id}.png`,
});

// Helper to replace removed createChat() method
const createChatInStore = (
  projectId?: string,
  assistantId?: string,
): string => {
  const id = crypto.randomUUID();
  const mockChat: Chat = {
    id,
    title: "New Chat",
    updatedAt: new Date(),
    messages: {},
    currentLeafId: null,
    projectId,
    assistantId,
  };
  useAppStore.setState((state) => ({
    chats: { ...state.chats, [id]: mockChat },
  }));
  return id;
};

// Helper to replace removed deleteChat() method
const deleteChatInStore = (chatId: string): void => {
  useAppStore.setState((state) => {
    const { [chatId]: deleted, ...rest } = state.chats;
    return { chats: rest };
  });
};

// Helper to replace removed setCurrentLeaf() method
const setCurrentLeafInStore = (chatId: string, leafId: string): void => {
  useAppStore.setState((state) => {
    if (!state.chats[chatId]) return state; // Do nothing if chat doesn't exist
    return {
      chats: {
        ...state.chats,
        [chatId]: { ...state.chats[chatId], currentLeafId: leafId },
      },
    };
  });
};

// ─── Tests ─────────────────────────────────────────────────────────────────
describe("ChatSlice — in-memory (optimistic) actions", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  // ── Initial state ───────────────────────────────────────────────────────
  describe("initial state", () => {
    it("starts with an empty chats map", () => {
      expect(useAppStore.getState().chats).toEqual({});
    });
  });

  // ── createChat ──────────────────────────────────────────────────────────
  describe("createChat (helper)", () => {
    it("returns a new UUID and adds the chat to store", () => {
      const id = createChatInStore();
      const chats = useAppStore.getState().chats;
      expect(id).toBeTruthy();
      expect(chats[id]).toBeDefined();
    });

    it("creates chat with default title 'New Chat'", () => {
      const id = createChatInStore();
      expect(useAppStore.getState().chats[id].title).toBe("New Chat");
    });

    it("stores projectId when provided", () => {
      const id = createChatInStore("proj-1");
      expect(useAppStore.getState().chats[id].projectId).toBe("proj-1");
    });

    it("stores assistantId when provided", () => {
      const id = createChatInStore(undefined, "asst-1");
      expect(useAppStore.getState().chats[id].assistantId).toBe("asst-1");
    });

    it("initialises with empty messages and null currentLeafId", () => {
      const id = createChatInStore();
      const chat = useAppStore.getState().chats[id];
      expect(chat.messages).toEqual({});
      expect(chat.currentLeafId).toBeNull();
    });

    it("each call returns a unique ID", () => {
      const a = createChatInStore();
      const b = createChatInStore();
      expect(a).not.toBe(b);
    });
  });

  // ── addMessage ──────────────────────────────────────────────────────────
  describe("addMessage", () => {
    it("adds a root message and sets currentLeafId", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hello",
        parentId: null,
        id: "msg-1",
      });
      const chat = useAppStore.getState().chats[chatId];
      expect(chat.messages["msg-1"]).toBeDefined();
      expect(chat.currentLeafId).toBe("msg-1");
    });

    it("links message to its parent's childrenIds", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Root",
        parentId: null,
        id: "root",
      });
      useAppStore.getState().addMessage(chatId, {
        role: "assistant",
        content: "Reply",
        parentId: "root",
        id: "child",
      });
      const parent = useAppStore.getState().chats[chatId].messages.root;
      expect(parent.childrenIds).toContain("child");
    });

    it("sets message role correctly", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "assistant",
        content: "Hi",
        parentId: null,
        id: "msg-1",
      });
      expect(useAppStore.getState().chats[chatId].messages["msg-1"].role).toBe(
        "assistant",
      );
    });

    it("generates a UUID when id is not provided", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hi",
        parentId: null,
      });
      const messages = useAppStore.getState().chats[chatId].messages;
      expect(Object.keys(messages)).toHaveLength(1);
    });

    it("stores attachments on the message", () => {
      const chatId = createChatInStore();
      const att = makeAttachment("att-1");
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hi",
        parentId: null,
        id: "msg-1",
        attachments: [att],
      });
      expect(
        useAppStore.getState().chats[chatId].messages["msg-1"].attachments,
      ).toEqual([att]);
    });

    it("does nothing when chatId does not exist", () => {
      useAppStore.getState().addMessage("nonexistent", {
        role: "user",
        content: "Hi",
        parentId: null,
        id: "msg-1",
      });
      expect(useAppStore.getState().chats.nonexistent).toBeUndefined();
    });
  });

  // ── deleteMessage ───────────────────────────────────────────────────────
  describe("deleteMessage", () => {
    it("removes the message from the chat", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hi",
        parentId: null,
        id: "msg-1",
      });
      useAppStore.getState().deleteMessage(chatId, "msg-1");
      expect(
        useAppStore.getState().chats[chatId].messages["msg-1"],
      ).toBeUndefined();
    });

    it("removes the message from parent's childrenIds", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Root",
        parentId: null,
        id: "root",
      });
      useAppStore.getState().addMessage(chatId, {
        role: "assistant",
        content: "Child",
        parentId: "root",
        id: "child",
      });
      useAppStore.getState().deleteMessage(chatId, "child");
      expect(
        useAppStore.getState().chats[chatId].messages.root.childrenIds,
      ).not.toContain("child");
    });

    it("recursively removes children of the deleted message", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Root",
        parentId: null,
        id: "root",
      });
      useAppStore.getState().addMessage(chatId, {
        role: "assistant",
        content: "Child",
        parentId: "root",
        id: "child",
      });
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Grandchild",
        parentId: "child",
        id: "grandchild",
      });
      useAppStore.getState().deleteMessage(chatId, "child");
      const msgs = useAppStore.getState().chats[chatId].messages;
      expect(msgs.child).toBeUndefined();
      expect(msgs.grandchild).toBeUndefined();
      expect(msgs.root).toBeDefined();
    });

    it("sets currentLeafId to parent after deletion", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Root",
        parentId: null,
        id: "root",
      });
      useAppStore.getState().addMessage(chatId, {
        role: "assistant",
        content: "Child",
        parentId: "root",
        id: "child",
      });
      useAppStore.getState().deleteMessage(chatId, "child");
      expect(useAppStore.getState().chats[chatId].currentLeafId).toBe("root");
    });

    it("does nothing when chatId does not exist", () => {
      useAppStore.getState().deleteMessage("nonexistent", "msg-1");
      expect(useAppStore.getState().chats.nonexistent).toBeUndefined();
    });
  });

  // ── setCurrentLeaf ──────────────────────────────────────────────────────
  describe("setCurrentLeaf (helper)", () => {
    it("updates currentLeafId for the given chat", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Root",
        parentId: null,
        id: "root",
      });
      useAppStore.getState().addMessage(chatId, {
        role: "assistant",
        content: "A",
        parentId: "root",
        id: "branch-a",
      });
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Root",
        parentId: null,
        id: "branch-b",
      });
      setCurrentLeafInStore(chatId, "branch-a");
      expect(useAppStore.getState().chats[chatId].currentLeafId).toBe(
        "branch-a",
      );
    });

    it("does nothing when chat does not exist", () => {
      setCurrentLeafInStore("nonexistent", "msg-1");
      expect(useAppStore.getState().chats.nonexistent).toBeUndefined();
    });
  });

  // ── deleteChat ──────────────────────────────────────────────────────────
  describe("deleteChat (helper)", () => {
    it("removes chat from the store", () => {
      const chatId = createChatInStore();
      deleteChatInStore(chatId);
      expect(useAppStore.getState().chats[chatId]).toBeUndefined();
    });

    it("does not affect other chats", () => {
      const a = createChatInStore();
      const b = createChatInStore();
      deleteChatInStore(a);
      expect(useAppStore.getState().chats[b]).toBeDefined();
    });
  });

  // ── updateMessageAttachments ────────────────────────────────────────────
  describe("updateMessageAttachments", () => {
    it("merges updated attachment data into existing attachments", () => {
      const chatId = createChatInStore();
      const att = makeAttachment("att-1");
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hi",
        parentId: null,
        id: "msg-1",
        attachments: [att],
      });
      useAppStore
        .getState()
        .updateMessageAttachments(chatId, "msg-1", [
          { ...att, dataUrl: "data:image/png;base64,abc" },
        ]);
      const updated =
        useAppStore.getState().chats[chatId].messages["msg-1"].attachments ??
        [];
      expect(updated[0].dataUrl).toBe("data:image/png;base64,abc");
    });

    it("does nothing when chat does not exist", () => {
      useAppStore
        .getState()
        .updateMessageAttachments("ghost", "msg-1", [makeAttachment("a")]);
      expect(useAppStore.getState().chats.ghost).toBeUndefined();
    });
  });

  // ── upsertChat ──────────────────────────────────────────────────────────
  describe("upsertChat", () => {
    it("inserts a chat that does not yet exist", () => {
      const chat: Chat = {
        id: "new-chat",
        title: "Upserted",
        updatedAt: new Date(),
        messages: {},
        currentLeafId: null,
      };
      useAppStore.getState().upsertChat(chat);
      expect(useAppStore.getState().chats["new-chat"]).toMatchObject({
        title: "Upserted",
      });
    });

    it("replaces an existing chat metadata", () => {
      const chatId = createChatInStore();
      const updated: Chat = {
        id: chatId,
        title: "Replaced",
        updatedAt: new Date(),
        messages: {},
        currentLeafId: null,
      };
      useAppStore.getState().upsertChat(updated);
      expect(useAppStore.getState().chats[chatId].title).toBe("Replaced");
    });

    it("preserves existing messages and currentLeafId when called with empty messages", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        id: "msg-1",
        role: "user",
        content: "Hello world",
      });

      const existingChat = useAppStore.getState().chats[chatId];
      expect(Object.keys(existingChat.messages)).toHaveLength(1);
      expect(existingChat.currentLeafId).toBe("msg-1");

      const updatePayload: Chat = {
        id: chatId,
        title: "Updated Title via Metadata Sync",
        updatedAt: new Date(),
        messages: {},
        currentLeafId: null,
      };

      useAppStore.getState().upsertChat(updatePayload);

      const updatedChat = useAppStore.getState().chats[chatId];
      expect(updatedChat.title).toBe("Updated Title via Metadata Sync");
      expect(updatedChat.messages).toEqual(existingChat.messages);
      expect(updatedChat.currentLeafId).toBe("msg-1");
    });

    it("replaces messages and currentLeafId when called with non-empty messages", () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        id: "msg-1",
        role: "user",
        content: "Initial message",
      });

      const newMessages = {
        "msg-replacement": {
          id: "msg-replacement",
          role: "assistant" as const,
          content: "Replaced message content",
          createdAt: new Date(),
          parentId: null,
          childrenIds: [],
          metadata: null,
          attachments: [],
        },
      };

      const updatePayload: Chat = {
        id: chatId,
        title: "Full Chat Replacement",
        updatedAt: new Date(),
        messages: newMessages,
        currentLeafId: "msg-replacement",
      };

      useAppStore.getState().upsertChat(updatePayload);

      const updatedChat = useAppStore.getState().chats[chatId];
      expect(updatedChat.title).toBe("Full Chat Replacement");
      expect(updatedChat.messages).toEqual(newMessages);
      expect(updatedChat.currentLeafId).toBe("msg-replacement");
    });
  });

  // ── loadChats ───────────────────────────────────────────────────────────
  describe("loadChats", () => {
    it("hydrates chats from rows", () => {
      useAppStore.getState().loadChats(
        [
          {
            id: "c1",
            title: "Chat 1",
            projectId: null,
            assistantId: null,
            currentLeafId: null,
            updatedAt: new Date().toISOString(),
          },
        ],
        [],
      );
      expect(useAppStore.getState().chats.c1).toBeDefined();
      expect(useAppStore.getState().chats.c1.title).toBe("Chat 1");
    });

    it("uses the row createdAt when the row provides one", () => {
      const createdAt = "2026-10-30T12:00:00.000Z";
      useAppStore.getState().loadChats(
        [
          {
            id: "c-created",
            title: "With CreatedAt",
            projectId: null,
            assistantId: null,
            currentLeafId: null,
            createdAt,
            updatedAt: createdAt,
          },
        ],
        [],
      );
      expect(useAppStore.getState().chats["c-created"].createdAt).toEqual(
        new Date(createdAt),
      );
    });

    it("links parent and child messages via childrenIds", () => {
      const now = new Date().toISOString();
      useAppStore.getState().loadChats(
        [
          {
            id: "c1",
            title: "Chat 1",
            projectId: null,
            assistantId: null,
            currentLeafId: "msg-2",
            updatedAt: now,
          },
        ],
        [
          {
            id: "msg-1",
            chatId: "c1",
            role: "user",
            content: "Hello",
            parentId: null,
            metadata: null,
            createdAt: now,
          },
          {
            id: "msg-2",
            chatId: "c1",
            role: "assistant",
            content: "World",
            parentId: "msg-1",
            metadata: null,
            createdAt: now,
          },
        ],
      );
      const msgs = useAppStore.getState().chats.c1.messages;
      expect(msgs["msg-1"].childrenIds).toContain("msg-2");
    });

    it("merges new rows with existing chats non-destructively", () => {
      const chatId = createChatInStore();
      useAppStore.getState().loadChats(
        [
          {
            id: "fresh",
            title: "Fresh",
            projectId: null,
            assistantId: null,
            currentLeafId: null,
            updatedAt: new Date().toISOString(),
          },
        ],
        [],
      );
      // original chat preserved (non-destructive merge)
      expect(useAppStore.getState().chats[chatId]).toBeDefined();
      expect(useAppStore.getState().chats.fresh).toBeDefined();
    });

    it("preserves existing chat messages and currentLeafId when loadChats is called with empty messageRows, while preserving unlisted chats", () => {
      const activeChatId = createChatInStore();
      const unlistedChatId = createChatInStore();

      useAppStore.getState().addMessage(activeChatId, {
        id: "msg-1",
        role: "user",
        content: "Existing prompt",
        parentId: null,
      });
      useAppStore.getState().addMessage(activeChatId, {
        id: "msg-2",
        role: "assistant",
        content: "Existing response",
        parentId: "msg-1",
      });

      expect(useAppStore.getState().chats[activeChatId].currentLeafId).toBe("msg-2");
      expect(Object.keys(useAppStore.getState().chats[activeChatId].messages)).toHaveLength(2);

      const now = new Date().toISOString();
      useAppStore.getState().loadChats(
        [
          {
            id: activeChatId,
            title: "Updated Title",
            projectId: null,
            assistantId: null,
            currentLeafId: null,
            updatedAt: now,
          },
        ],
        [],
      );

      const state = useAppStore.getState();
      expect(state.chats[unlistedChatId]).toBeDefined();
      expect(state.chats[activeChatId]).toBeDefined();
      expect(state.chats[activeChatId].title).toBe("Updated Title");
      expect(state.chats[activeChatId].messages["msg-1"]).toBeDefined();
      expect(state.chats[activeChatId].messages["msg-2"]).toBeDefined();
      expect(state.chats[activeChatId].currentLeafId).toBe("msg-2");
    });

    it("updates messages when incoming message rows are provided for a specific chat", () => {
      const chatId = createChatInStore();

      useAppStore.getState().addMessage(chatId, {
        id: "old-msg",
        role: "user",
        content: "Old message",
        parentId: null,
      });

      const now = new Date().toISOString();
      useAppStore.getState().loadChats(
        [
          {
            id: chatId,
            title: "Chat with new messages",
            projectId: null,
            assistantId: null,
            currentLeafId: "new-msg-2",
            updatedAt: now,
          },
        ],
        [
          {
            id: "new-msg-1",
            chatId,
            role: "user",
            content: "New prompt",
            parentId: null,
            metadata: null,
            createdAt: now,
          },
          {
            id: "new-msg-2",
            chatId,
            role: "assistant",
            content: "New reply",
            parentId: "new-msg-1",
            metadata: null,
            createdAt: now,
          },
        ],
      );

      const chat = useAppStore.getState().chats[chatId];
      expect(chat.messages["old-msg"]).toBeUndefined();
      expect(chat.messages["new-msg-1"]).toBeDefined();
      expect(chat.messages["new-msg-2"]).toBeDefined();
      expect(chat.currentLeafId).toBe("new-msg-2");
    });
  });
});

// ─── DB (async) actions ────────────────────────────────────────────────────
describe("ChatSlice — DB actions", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  describe("createChatDb", () => {
    it("calls the server action and adds the returned chat to store", async () => {
      const now = new Date().toISOString();
      vi.mocked(createChatAction).mockResolvedValueOnce({
        id: "db-chat-1",
        title: "DB Chat",
        projectId: null,
        assistantId: null,
        currentLeafId: null,
        userId: "user-1",
        createdAt: now,
        updatedAt: now,
      });
      const id = await useAppStore.getState().createChatDb("DB Chat");
      expect(id).toBe("db-chat-1");
      expect(useAppStore.getState().chats["db-chat-1"]).toBeDefined();

      // Test Result shape ok: true
      vi.mocked(createChatAction).mockResolvedValueOnce({
        ok: true,
        value: {
          id: "db-chat-2",
          title: "DB Chat 2",
          projectId: null,
          assistantId: null,
          currentLeafId: null,
          userId: "user-1",
          createdAt: now,
          updatedAt: now,
        },
      } as any);
      const id2 = await useAppStore.getState().createChatDb("DB Chat 2");
      expect(id2).toBe("db-chat-2");
      expect(useAppStore.getState().chats["db-chat-2"]).toBeDefined();

      // Test Result shape ok: false throws error
      vi.mocked(createChatAction).mockResolvedValueOnce({
        ok: false,
        error: { message: "Server refused to create chat" },
      } as any);
      await expect(
        useAppStore.getState().createChatDb("DB Chat Fail"),
      ).rejects.toThrow("Server refused to create chat");

      // Test Result shape ok: false with no error message fallback
      vi.mocked(createChatAction).mockResolvedValueOnce({
        ok: false,
        error: {},
      } as any);
      await expect(
        useAppStore.getState().createChatDb("DB Chat Fail Default"),
      ).rejects.toThrow("Failed to create chat");
    });
  });

  describe("deleteChatDb", () => {
    it("removes chat from store after server action", async () => {
      const chatId = createChatInStore();
      await useAppStore.getState().deleteChatDb(chatId);
      expect(useAppStore.getState().chats[chatId]).toBeUndefined();
    });
  });

  describe("renameChatDb", () => {
    it("updates chat title after server action", async () => {
      const chatId = createChatInStore();
      const now = new Date().toISOString();
      vi.mocked(renameChatAction).mockResolvedValueOnce({
        id: chatId,
        title: "Renamed",
        projectId: null,
        assistantId: null,
        currentLeafId: null,
        userId: "user-1",
        createdAt: now,
        updatedAt: now,
      });
      await useAppStore.getState().renameChatDb(chatId, "Renamed");
      expect(useAppStore.getState().chats[chatId].title).toBe("Renamed");
    });
  });

  describe("moveChatDb", () => {
    it("updates chat projectId after server action", async () => {
      const chatId = createChatInStore();
      const now = new Date().toISOString();
      vi.mocked(moveChatAction).mockResolvedValueOnce({
        id: chatId,
        title: "Chat",
        projectId: "proj-99",
        assistantId: null,
        currentLeafId: null,
        userId: "user-1",
        createdAt: now,
        updatedAt: now,
      });
      await useAppStore.getState().moveChatDb(chatId, "proj-99");
      expect(useAppStore.getState().chats[chatId].projectId).toBe("proj-99");
    });

    it("sets projectId to undefined when server returns null", async () => {
      const chatId = createChatInStore("proj-1");
      const now = new Date().toISOString();
      vi.mocked(moveChatAction).mockResolvedValueOnce({
        id: chatId,
        title: "Chat",
        projectId: null,
        assistantId: null,
        currentLeafId: null,
        userId: "user-1",
        createdAt: now,
        updatedAt: now,
      });
      await useAppStore.getState().moveChatDb(chatId, null);
      expect(useAppStore.getState().chats[chatId].projectId).toBeNull();
    });
  });

  describe("deleteMessageDb", () => {
    it("removes the message from the store and calls server action", async () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hello",
        parentId: null,
        id: "msg-1",
      });
      await useAppStore.getState().deleteMessageDb(chatId, "msg-1");
      expect(
        useAppStore.getState().chats[chatId].messages["msg-1"],
      ).toBeUndefined();
    });

    it("rejects and does not update store when the server action fails", async () => {
      const { deleteMessage: deleteMsgAction } = await import(
        "@/actions/chats/delete-message"
      );
      vi.mocked(deleteMsgAction).mockRejectedValueOnce(new Error("DB error"));
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hello",
        parentId: null,
        id: "msg-1",
      });
      await expect(
        useAppStore.getState().deleteMessageDb(chatId, "msg-1"),
      ).rejects.toThrow("DB error");
      expect(
        useAppStore.getState().chats[chatId].messages["msg-1"],
      ).toBeDefined();
    });

    it("keeps remaining chats when the chat vanishes before rollback captures it", async () => {
      // Covers the `previousChat ? ... : state.chats` false arm at line 320.
      // previousChat is read immediately after the existence guard, so the
      // chat must disappear between those two reads. A one-shot getter on the
      // chats record simulates that: the guard read sees the chat, the
      // rollback capture read sees undefined.
      const { deleteMessage: deleteMsgAction } = await import(
        "@/actions/chats/delete-message"
      );
      vi.mocked(deleteMsgAction).mockRejectedValueOnce(new Error("DB error"));
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hello",
        parentId: null,
        id: "msg-1",
      });
      const otherChatId = createChatInStore();

      const realChat = useAppStore.getState().chats[chatId];
      let read = false;
      Object.defineProperty(useAppStore.getState().chats, chatId, {
        configurable: true,
        enumerable: true,
        get: () => {
          if (!read) {
            read = true;
            return realChat;
          }
          return undefined;
        },
      });

      await expect(
        useAppStore.getState().deleteMessageDb(chatId, "msg-1"),
      ).rejects.toThrow("DB error");

      expect(useAppStore.getState().chats[otherChatId]).toBeDefined();
    });
  });

  describe("setCurrentLeafDb", () => {
    it("updates currentLeafId in store and calls server action", async () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Root",
        parentId: null,
        id: "root",
      });
      useAppStore.getState().addMessage(chatId, {
        role: "assistant",
        content: "Child",
        parentId: "root",
        id: "child",
      });
      await useAppStore.getState().setCurrentLeafDb(chatId, "root");
      expect(useAppStore.getState().chats[chatId].currentLeafId).toBe("root");
    });

    it("returns { ok: false } and rolls back on server action error", async () => {
      const { updateCurrentLeaf } = await import(
        "@/actions/chats/update-current-leaf"
      );
      vi.mocked(updateCurrentLeaf).mockRejectedValueOnce(new Error("DB error"));
      const chatId = createChatInStore();
      const res = await useAppStore
        .getState()
        .setCurrentLeafDb(chatId, "leaf-1");
      expect(res).toEqual({
        ok: false,
        error: {
          code: "INTERNAL",
          message: "DB error",
          ref: expect.any(String),
        },
      });
      expect(useAppStore.getState().chats[chatId].currentLeafId).toBeNull();
    });

    it("rolls back when updateCurrentLeaf returns { ok: false }", async () => {
      const { updateCurrentLeaf } = await import(
        "@/actions/chats/update-current-leaf"
      );
      vi.mocked(updateCurrentLeaf).mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Failed leaf" },
      } as never);
      const chatId = createChatInStore();
      const res = await useAppStore
        .getState()
        .setCurrentLeafDb(chatId, "leaf-1");
      expect(res).toEqual({
        ok: false,
        error: { code: "INTERNAL", message: "Failed leaf" },
      });
      expect(useAppStore.getState().chats[chatId].currentLeafId).toBeNull();
    });
  });

  describe("updateMessageMetadataDb", () => {
    it("updates metadata in store and calls server action", async () => {
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hello",
        parentId: null,
        id: "msg-1",
      });
      const metadata = JSON.stringify({ reasoning: "Some reasoning" });
      await useAppStore
        .getState()
        .updateMessageMetadataDb(chatId, "msg-1", metadata);
      expect(
        useAppStore.getState().chats[chatId].messages["msg-1"].metadata,
      ).toBe(metadata);
    });

    it("does nothing when chat does not exist", async () => {
      await expect(
        useAppStore.getState().updateMessageMetadataDb("ghost", "msg-1", "{}"),
      ).resolves.toBeUndefined();
    });

    it("does nothing when message does not exist", async () => {
      const chatId = createChatInStore();
      await expect(
        useAppStore
          .getState()
          .updateMessageMetadataDb(chatId, "nonexistent", "{}"),
      ).resolves.toBeUndefined();
    });

    it("returns { ok: false } and rolls back on server action error", async () => {
      const { updateMessageMetadata } = await import(
        "@/actions/chats/update-message-metadata"
      );
      vi.mocked(updateMessageMetadata).mockRejectedValueOnce(
        new Error("DB error"),
      );
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hello",
        parentId: null,
        id: "msg-1",
      });
      const res = await useAppStore
        .getState()
        .updateMessageMetadataDb(chatId, "msg-1", "{}");
      expect(res).toEqual({
        ok: false,
        error: {
          code: "INTERNAL",
          message: "DB error",
          ref: expect.any(String),
        },
      });
      expect(
        useAppStore.getState().chats[chatId].messages["msg-1"].metadata,
      ).toBeNull();
    });

    it("rolls back when updateMessageMetadata returns { ok: false }", async () => {
      const { updateMessageMetadata } = await import(
        "@/actions/chats/update-message-metadata"
      );
      vi.mocked(updateMessageMetadata).mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Too big" },
      } as never);
      const chatId = createChatInStore();
      useAppStore.getState().addMessage(chatId, {
        role: "user",
        content: "Hello",
        parentId: null,
        id: "msg-1",
      });
      const res = await useAppStore
        .getState()
        .updateMessageMetadataDb(chatId, "msg-1", "{}");
      expect(res).toEqual({
        ok: false,
        error: { code: "INTERNAL", message: "Too big" },
      });
      expect(
        useAppStore.getState().chats[chatId].messages["msg-1"].metadata,
      ).toBeNull();
    });
  });
});

// ─── loadChats — additional branch coverage ────────────────────────────────
describe("ChatSlice — loadChats branch coverage", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("skips messages whose chatId does not match any loaded chat", () => {
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: null,
          updatedAt: new Date().toISOString(),
        },
      ],
      [
        {
          id: "orphan",
          chatId: "c999",
          role: "user",
          content: "Lost",
          parentId: null,
          metadata: null,
          createdAt: new Date().toISOString(),
        },
      ],
    );
    const chat = useAppStore.getState().chats.c1;
    expect(Object.keys(chat.messages)).toHaveLength(0);
  });

  it("gracefully handles invalid JSON in message metadata (catch branch)", () => {
    const now = new Date().toISOString();
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: null,
          updatedAt: now,
        },
      ],
      [
        {
          id: "msg-1",
          chatId: "c1",
          role: "user",
          content: "Hello",
          parentId: null,
          metadata: "NOT_JSON",
          createdAt: now,
        },
      ],
    );
    const msg = useAppStore.getState().chats.c1.messages["msg-1"];
    expect(msg).toBeDefined();
    expect(msg.reasoning).toBeUndefined();
  });

  it("sets reasoning to undefined when metadata parses but safeParse fails", () => {
    const now = new Date().toISOString();
    // Valid JSON but does not match messageMetadataSchema (e.g. wrong shape)
    const badMetadata = JSON.stringify({ toolCalls: "not-an-array" });
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: null,
          updatedAt: now,
        },
      ],
      [
        {
          id: "msg-1",
          chatId: "c1",
          role: "user",
          content: "Hello",
          parentId: null,
          metadata: badMetadata,
          createdAt: now,
        },
      ],
    );
    const msg = useAppStore.getState().chats.c1.messages["msg-1"];
    expect(msg.reasoning).toBeUndefined();
  });

  it("attaches image attachments to messages", () => {
    const now = new Date().toISOString();
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: null,
          updatedAt: now,
        },
      ],
      [
        {
          id: "msg-1",
          chatId: "c1",
          role: "user",
          content: "Photo",
          parentId: null,
          metadata: null,
          createdAt: now,
        },
      ],
      [
        {
          id: "att-1",
          messageId: "msg-1",
          name: "photo.png",
          mimeType: "image/png",
          size: 1024,
          key: "uploads/photo.png",
        },
      ],
    );
    const attachments =
      useAppStore.getState().chats.c1.messages["msg-1"].attachments;
    expect(attachments).toHaveLength(1);
    expect(attachments[0].type).toBe("image");
    expect(attachments[0].name).toBe("photo.png");
  });

  it("attaches document attachments with type 'document'", () => {
    const now = new Date().toISOString();
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: null,
          updatedAt: now,
        },
      ],
      [
        {
          id: "msg-1",
          chatId: "c1",
          role: "user",
          content: "File",
          parentId: null,
          metadata: null,
          createdAt: now,
        },
      ],
      [
        {
          id: "att-1",
          messageId: "msg-1",
          name: "report.pdf",
          mimeType: "application/pdf",
          size: 5000,
          key: "uploads/report.pdf",
        },
      ],
    );
    const attachments =
      useAppStore.getState().chats.c1.messages["msg-1"].attachments;
    expect(attachments[0].type).toBe("document");
  });

  it("skips attachments whose messageId does not exist in any chat", () => {
    const now = new Date().toISOString();
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: null,
          updatedAt: now,
        },
      ],
      [
        {
          id: "msg-1",
          chatId: "c1",
          role: "user",
          content: "Hello",
          parentId: null,
          metadata: null,
          createdAt: now,
        },
      ],
      [
        {
          id: "att-1",
          messageId: "ghost-msg",
          name: "file.png",
          mimeType: "image/png",
          size: 100,
          key: "uploads/file.png",
        },
      ],
    );
    const attachments =
      useAppStore.getState().chats.c1.messages["msg-1"].attachments;
    expect(attachments).toHaveLength(0);
  });

  it("does not build childrenIds for orphaned parent references", () => {
    const now = new Date().toISOString();
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: null,
          updatedAt: now,
        },
      ],
      [
        {
          id: "msg-1",
          chatId: "c1",
          role: "user",
          content: "Hello",
          parentId: "does-not-exist",
          metadata: null,
          createdAt: now,
        },
      ],
    );
    const msg = useAppStore.getState().chats.c1.messages["msg-1"];
    expect(msg.childrenIds).toHaveLength(0);
  });
});

// ─── T5.3 scoped rollback ──────────────────────────────────────────────────
describe("T5.3 scoped rollback does not clobber entity state", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("renameChatDb failure preserves projects array", async () => {
    useAppStore.setState((s) => ({
      ...s,
      projects: [
        {
          id: "p1",
          name: "Project 1",
          userId: "u1",
          description: "",
          globalPrompt: "",
          tools: [],
          knowledgebaseId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    }));
    useAppStore.setState((s) => ({
      ...s,
      chats: {
        chat1: {
          id: "chat1",
          title: "old",
          projectId: undefined,
          assistantId: undefined,
          knowledgebaseId: null,
          updatedAt: new Date(),
          messages: {},
          currentLeafId: null,
        },
      },
    }));
    vi.mocked(renameChatAction).mockRejectedValueOnce(new Error("DB error"));
    await useAppStore
      .getState()
      .renameChatDb("chat1", "new title")
      .catch(() => {});
    expect(useAppStore.getState().projects).toHaveLength(1);
    expect(useAppStore.getState().projects[0].id).toBe("p1");
  });

  it("scoped rollbacks preserve concurrent edits to other chats", async () => {
    const baseChat1: Chat = {
      id: "chat1",
      title: "Chat 1 Original",
      projectId: "proj-1",
      assistantId: undefined,
      knowledgebaseId: "kb-1",
      createdAt: new Date(),
      updatedAt: new Date(),
      messages: {
        m1: {
          id: "m1",
          role: "user",
          content: "Hello",
          createdAt: new Date(),
          parentId: null,
          childrenIds: [],
          metadata: { note: "original" },
        },
      },
      currentLeafId: "m1",
    };

    const baseChat2: Chat = {
      id: "chat2",
      title: "Chat 2",
      projectId: undefined,
      assistantId: undefined,
      knowledgebaseId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      messages: {},
      currentLeafId: null,
    };

    // 1. renameChatDb failure preserves chat2
    useAppStore.setState({ chats: { chat1: { ...baseChat1 }, chat2: { ...baseChat2 } } });
    vi.mocked(renameChatAction).mockImplementationOnce(async () => {
      // Simulate concurrent update to chat2 while chat1 action is in-flight
      useAppStore.setState((s) => ({
        chats: { ...s.chats, chat2: { ...baseChat2, title: "Chat 2 Concurrent Edit" } },
      }));
      throw new Error("Rename failed");
    });
    await useAppStore.getState().renameChatDb("chat1", "Chat 1 Renamed");
    expect(useAppStore.getState().chats.chat1.title).toBe("Chat 1 Original");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2 Concurrent Edit");

    // 2. moveChatDb failure preserves chat2
    useAppStore.setState({ chats: { chat1: { ...baseChat1 }, chat2: { ...baseChat2 } } });
    vi.mocked(moveChatAction).mockImplementationOnce(async () => {
      useAppStore.setState((s) => ({
        chats: { ...s.chats, chat2: { ...baseChat2, title: "Chat 2 Moved Edit" } },
      }));
      throw new Error("Move failed");
    });
    await useAppStore.getState().moveChatDb("chat1", "proj-2");
    expect(useAppStore.getState().chats.chat1.projectId).toBe("proj-1");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2 Moved Edit");

    // 3. setKnowledgebaseDb failure preserves chat2
    useAppStore.setState({ chats: { chat1: { ...baseChat1 }, chat2: { ...baseChat2 } } });
    vi.mocked(updateChatKnowledgebaseAction).mockImplementationOnce(async () => {
      useAppStore.setState((s) => ({
        chats: { ...s.chats, chat2: { ...baseChat2, title: "Chat 2 KB Edit" } },
      }));
      throw new Error("KB update failed");
    });
    await useAppStore.getState().setKnowledgebaseDb("chat1", "kb-2");
    expect(useAppStore.getState().chats.chat1.knowledgebaseId).toBe("kb-1");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2 KB Edit");

    // 4. setCurrentLeafDb failure preserves chat2
    useAppStore.setState({ chats: { chat1: { ...baseChat1 }, chat2: { ...baseChat2 } } });
    vi.mocked(updateCurrentLeafAction).mockImplementationOnce(async () => {
      useAppStore.setState((s) => ({
        chats: { ...s.chats, chat2: { ...baseChat2, title: "Chat 2 Leaf Edit" } },
      }));
      throw new Error("Leaf update failed");
    });
    await useAppStore.getState().setCurrentLeafDb("chat1", "other-leaf");
    expect(useAppStore.getState().chats.chat1.currentLeafId).toBe("m1");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2 Leaf Edit");

    // 5. updateMessageMetadataDb failure preserves chat2
    useAppStore.setState({ chats: { chat1: { ...baseChat1 }, chat2: { ...baseChat2 } } });
    vi.mocked(updateMessageMetadataAction).mockImplementationOnce(async () => {
      useAppStore.setState((s) => ({
        chats: { ...s.chats, chat2: { ...baseChat2, title: "Chat 2 Meta Edit" } },
      }));
      throw new Error("Metadata update failed");
    });
    await useAppStore.getState().updateMessageMetadataDb("chat1", "m1", { note: "changed" });
    expect(useAppStore.getState().chats.chat1.messages.m1.metadata).toEqual({ note: "original" });
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2 Meta Edit");

    // 6. deleteChatDb failure preserves chat2
    useAppStore.setState({ chats: { chat1: { ...baseChat1 }, chat2: { ...baseChat2 } } });
    vi.mocked(deleteChatAction).mockImplementationOnce(async () => {
      useAppStore.setState((s) => ({
        chats: { ...s.chats, chat2: { ...baseChat2, title: "Chat 2 Delete Edit" } },
      }));
      throw new Error("Delete chat failed");
    });
    await useAppStore.getState().deleteChatDb("chat1");
    expect(useAppStore.getState().chats.chat1).toBeDefined();
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2 Delete Edit");

    // 7. deleteMessageDb failure preserves chat2
    useAppStore.setState({ chats: { chat1: { ...baseChat1 }, chat2: { ...baseChat2 } } });
    vi.mocked(deleteMessageAction).mockImplementationOnce(async () => {
      useAppStore.setState((s) => ({
        chats: { ...s.chats, chat2: { ...baseChat2, title: "Chat 2 DeleteMsg Edit" } },
      }));
      throw new Error("Delete msg failed");
    });
    await expect(useAppStore.getState().deleteMessageDb("chat1", "m1")).rejects.toThrow("Delete msg failed");
    expect(useAppStore.getState().chats.chat1.messages.m1).toBeDefined();
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2 DeleteMsg Edit");

    // 8. Error rollback when chat does not exist in store (falsy branch of previousChat ? ... : state.chats)
    useAppStore.setState({ chats: { chat2: { ...baseChat2 } } });
    vi.mocked(renameChatAction).mockRejectedValueOnce(new Error("Missing chat rename fail"));
    await useAppStore.getState().renameChatDb("non-existent-chat", "New Title");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2");

    vi.mocked(moveChatAction).mockRejectedValueOnce(new Error("Missing chat move fail"));
    await useAppStore.getState().moveChatDb("non-existent-chat", "proj-x");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2");

    vi.mocked(deleteChatAction).mockRejectedValueOnce(new Error("Missing chat delete fail"));
    await useAppStore.getState().deleteChatDb("non-existent-chat");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2");

    vi.mocked(updateChatKnowledgebaseAction).mockRejectedValueOnce(new Error("Missing chat kb fail"));
    await useAppStore.getState().setKnowledgebaseDb("non-existent-chat", "kb-x");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2");

    vi.mocked(updateCurrentLeafAction).mockRejectedValueOnce(new Error("Missing chat leaf fail"));
    await useAppStore.getState().setCurrentLeafDb("non-existent-chat", "leaf-x");
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2");

    vi.mocked(updateMessageMetadataAction).mockRejectedValueOnce(new Error("Missing chat meta fail"));
    await useAppStore.getState().updateMessageMetadataDb("non-existent-chat", "msg-x", {});
    expect(useAppStore.getState().chats.chat2.title).toBe("Chat 2");

    // 9. Server action returns ok: false (Result error) rollback
    useAppStore.setState({ chats: { chat1: { ...baseChat1 } } });
    vi.mocked(renameChatAction).mockResolvedValueOnce({ ok: false, error: { message: "rename failed" } } as any);
    await useAppStore.getState().renameChatDb("chat1", "Renamed Fail");
    expect(useAppStore.getState().chats.chat1.title).toBe("Chat 1 Original");

    vi.mocked(moveChatAction).mockResolvedValueOnce({ ok: false, error: { message: "move failed" } } as any);
    await useAppStore.getState().moveChatDb("chat1", "proj-999");
    expect(useAppStore.getState().chats.chat1.projectId).toBe("proj-1");

    vi.mocked(deleteChatAction).mockResolvedValueOnce({ ok: false, error: { message: "delete failed" } } as any);
    await useAppStore.getState().deleteChatDb("chat1");
    expect(useAppStore.getState().chats.chat1).toBeDefined();

    vi.mocked(updateChatKnowledgebaseAction).mockResolvedValueOnce({ ok: false, error: { message: "kb failed" } } as any);
    await useAppStore.getState().setKnowledgebaseDb("chat1", "kb-999");
    expect(useAppStore.getState().chats.chat1.knowledgebaseId).toBe("kb-1");
  });

  it("deleteMessageDb calculates newLeafId from deepest leaf of parent and handles rollback", async () => {
    useAppStore.setState({
      chats: {
        chat1: {
          id: "chat1",
          title: "Chat 1",
          projectId: undefined,
          assistantId: undefined,
          knowledgebaseId: null,
          updatedAt: new Date(),
          messages: {
            root: {
              id: "root",
              parentId: null,
              childrenIds: ["child1"],
              role: "user",
              content: "root",
              parts: [],
              createdAt: new Date(),
            },
            child1: {
              id: "child1",
              parentId: "root",
              childrenIds: [],
              role: "assistant",
              content: "child",
              parts: [],
              createdAt: new Date(),
            },
          },
          currentLeafId: "child1",
        },
      },
    });

    // 1. Success case
    await useAppStore.getState().deleteMessageDb("chat1", "child1");
    expect(deleteMessageAction).toHaveBeenCalledWith("chat1", "child1", "root");
    expect(useAppStore.getState().chats.chat1.messages.child1).toBeUndefined();

    // 2. Chat not found
    await useAppStore.getState().deleteMessageDb("missing-chat", "msg");

    // 3. Rollback on failure
    useAppStore.setState({
      chats: {
        chat1: {
          id: "chat1",
          title: "Chat 1",
          projectId: undefined,
          assistantId: undefined,
          knowledgebaseId: null,
          updatedAt: new Date(),
          messages: {
            m1: {
              id: "m1",
              parentId: null,
              childrenIds: [],
              role: "user",
              content: "m1",
              parts: [],
              createdAt: new Date(),
            },
          },
          currentLeafId: "m1",
        },
      },
    });
    vi.mocked(deleteMessageAction).mockRejectedValueOnce(new Error("DB delete fail"));
    await expect(
      useAppStore.getState().deleteMessageDb("chat1", "m1"),
    ).rejects.toThrow("DB delete fail");
    expect(useAppStore.getState().chats.chat1.messages.m1).toBeDefined();
  });

  it("moveChatDb rolls back on server action failure", async () => {
    useAppStore.setState({
      chats: {
        chat1: {
          id: "chat1",
          title: "Chat 1",
          projectId: "proj-old",
          assistantId: undefined,
          knowledgebaseId: null,
          updatedAt: new Date(),
          messages: {},
          currentLeafId: null,
        },
      },
    });

    vi.mocked(moveChatAction).mockRejectedValueOnce(new Error("Move failed"));
    await useAppStore.getState().moveChatDb("chat1", "proj-new");
    expect(useAppStore.getState().chats.chat1.projectId).toBe("proj-old");
  });

  it("deleteChatDb deletes chat from store and rolls back on failure", async () => {
    useAppStore.setState({
      chats: {
        chat1: {
          id: "chat1",
          title: "Chat 1",
          projectId: undefined,
          assistantId: undefined,
          knowledgebaseId: null,
          updatedAt: new Date(),
          messages: {},
          currentLeafId: null,
        },
      },
    });

    // 1. Success
    await useAppStore.getState().deleteChatDb("chat1");
    expect(useAppStore.getState().chats.chat1).toBeUndefined();

    // 2. Failure with rollback
    useAppStore.setState({
      chats: {
        chat2: {
          id: "chat2",
          title: "Chat 2",
          projectId: undefined,
          assistantId: undefined,
          knowledgebaseId: null,
          updatedAt: new Date(),
          messages: {},
          currentLeafId: null,
        },
      },
    });
    vi.mocked(deleteChatAction).mockRejectedValueOnce(new Error("Delete failed"));
    await useAppStore.getState().deleteChatDb("chat2");
    expect(useAppStore.getState().chats.chat2).toBeDefined();
  });

  it("setKnowledgebaseDb updates knowledgebase on chat and handles missing chat and rollback", async () => {
    useAppStore.setState({
      chats: {
        chat1: {
          id: "chat1",
          title: "Chat 1",
          projectId: undefined,
          assistantId: undefined,
          knowledgebaseId: null,
          updatedAt: new Date(),
          messages: {},
          currentLeafId: null,
        },
      },
    });

    // 1. Chat does not exist
    await useAppStore.getState().setKnowledgebaseDb("missing-chat", "kb-1");

    // 2. Success
    await useAppStore.getState().setKnowledgebaseDb("chat1", "kb-1");
    expect(useAppStore.getState().chats.chat1.knowledgebaseId).toBe("kb-1");
    expect(updateChatKnowledgebaseAction).toHaveBeenCalledWith({
      chatId: "chat1",
      knowledgebaseId: "kb-1",
    });

    // 3. Rollback on failure
    vi.mocked(updateChatKnowledgebaseAction).mockRejectedValueOnce(
      new Error("KB update failed"),
    );
    await useAppStore.getState().setKnowledgebaseDb("chat1", "kb-2");
    expect(useAppStore.getState().chats.chat1.knowledgebaseId).toBe("kb-1");
  });
});

// ─── Early-return guards: the reducer must return the SAME state object ────
// Each guard does `if (!x) return state;`. Zustand's `set` short-circuits on
// `Object.is(nextState, state)`, so the observable proof that the guard fired
// is that the store's top-level state reference is untouched. If a guard were
// deleted, the reducer would spread `undefined` into a new state object and the
// identity assertion below would fail.
describe("ChatSlice — missing-entity early-return guards", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("setCurrentLeafDb returns the same state when the chat does not exist", async () => {
    useAppStore.getState().addMessage("nope", {
      role: "user",
      content: "unused",
      parentId: null,
      id: "seed",
    });
    const before = useAppStore.getState();
    const chatsBefore = before.chats;

    await useAppStore.getState().setCurrentLeafDb("nope", "leaf-1");

    const after = useAppStore.getState();
    expect(after).toBe(before);
    expect(after.chats).toBe(chatsBefore);
    expect(after.chats).toEqual({});
  });

  it("updateMessageAttachments returns the same state when the message does not exist", () => {
    const chatId = createChatInStore();
    const before = useAppStore.getState();
    const chatsBefore = before.chats;
    const messagesBefore = chatsBefore[chatId].messages;

    useAppStore
      .getState()
      .updateMessageAttachments(chatId, "ghost-msg", [makeAttachment("att-x")]);

    const after = useAppStore.getState();
    expect(after).toBe(before);
    expect(after.chats).toBe(chatsBefore);
    expect(after.chats[chatId].messages).toBe(messagesBefore);
  });

  it("loadChats skips pass-2 linking when a child row's chat is not loaded", () => {
    // The orphan's chatId is absent from `rows`, so `chats[m.chatId]` is
    // undefined in pass 2 (its parentId is set, so the loop body is reached).
    // The `continue` keeps the walk alive; without it the loop would throw on
    // `undefined.messages`.
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: "child",
          updatedAt: new Date().toISOString(),
        },
      ],
      [
        {
          id: "child",
          chatId: "c1",
          role: "assistant",
          content: "answer",
          parentId: "orphan-parent",
          metadata: null,
          createdAt: new Date().toISOString(),
        },
        {
          id: "orphan",
          chatId: "c-missing",
          role: "user",
          content: "orphan",
          parentId: "some-parent",
          metadata: null,
          createdAt: new Date().toISOString(),
        },
      ],
    );

    const chat = useAppStore.getState().chats.c1;
    expect(Object.keys(chat.messages)).toEqual(["child"]);
    // The orphaned parent does not exist, so no childrenIds entry is created.
    expect(chat.messages.child.childrenIds).toEqual([]);
  });

  it("renameChatDb returns the same state when the chat does not exist", async () => {
    const before = useAppStore.getState();
    const chatsBefore = before.chats;

    await useAppStore.getState().renameChatDb("ghost", "Renamed");

    const after = useAppStore.getState();
    expect(after).toBe(before);
    expect(after.chats).toBe(chatsBefore);
    // The server action is still attempted; a rejected call is swallowed.
    expect(vi.mocked(renameChatAction)).toHaveBeenCalledWith("ghost", "Renamed");
  });

  it("moveChatDb returns the same state when the chat does not exist", async () => {
    const before = useAppStore.getState();
    const chatsBefore = before.chats;

    await useAppStore.getState().moveChatDb("ghost", "proj-9");

    const after = useAppStore.getState();
    expect(after).toBe(before);
    expect(after.chats).toBe(chatsBefore);
    expect(vi.mocked(moveChatAction)).toHaveBeenCalledWith("ghost", "proj-9");
  });
});

// ─── updateMessageAttachments: defined-attachments arm + pass-through ──────
describe("ChatSlice — updateMessageAttachments attachment mapping", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("leaves attachments absent from the update map as the same object", () => {
    const chatId = createChatInStore();
    const kept = makeAttachment("att-keep");
    const replaced = makeAttachment("att-replace");
    useAppStore.getState().addMessage(chatId, {
      role: "user",
      content: "Hi",
      parentId: null,
      id: "msg-1",
      attachments: [kept, replaced],
    });

    useAppStore
      .getState()
      .updateMessageAttachments(chatId, "msg-1", [
        { ...replaced, dataUrl: "data:image/png;base64,zzz" },
      ]);

    const updated = useAppStore.getState().chats[chatId].messages["msg-1"]
      .attachments;
    expect(updated).toHaveLength(2);
    // Not in the update map → the ternary's `: a` arm returns the original
    // object by reference, untouched.
    expect(updated[0]).toBe(kept);
    expect(updated[0].dataUrl).toBe("");
    // In the update map → a merged copy, not the input object.
    expect(updated[1]).not.toBe(replaced);
    expect(updated[1].dataUrl).toBe("data:image/png;base64,zzz");
    expect(updated[1].id).toBe("att-replace");
  });

  it("maps spreadsheet mime types during loadChats", () => {
    useAppStore.getState().loadChats(
      [
        {
          id: "c1",
          title: "Chat",
          projectId: null,
          assistantId: null,
          currentLeafId: "m1",
          updatedAt: new Date().toISOString(),
        },
      ],
      [
        {
          id: "m1",
          chatId: "c1",
          role: "user",
          content: "here is the sheet",
          parentId: null,
          metadata: null,
          createdAt: new Date().toISOString(),
        },
      ],
      [
        {
          id: "a1",
          messageId: "m1",
          name: "data.csv",
          mimeType: "text/csv",
          size: 20,
          key: "uploads/user-1/data.csv",
          extractedText: "a,b",
        },
        {
          id: "a2",
          messageId: "m1",
          name: "notes.txt",
          mimeType: "text/plain",
          size: 5,
          key: "uploads/user-1/notes.txt",
          extractedText: null,
        },
      ],
    );

    const atts = useAppStore.getState().chats.c1.messages.m1.attachments!;
    expect(atts.map((a) => [a.name, a.type])).toEqual([
      ["data.csv", "spreadsheet"],
      ["notes.txt", "document"],
    ]);
  });

  it("maps an empty array when the stored message has no attachments field", () => {
    // `msg.attachments ?? []` — the left operand is nullish, so the fallback
    // array is mapped instead. addMessage always normalises to [], so the
    // state is seeded directly to produce a genuinely absent field.
    useAppStore.setState({
      chats: {
        c1: {
          id: "c1",
          title: "Chat",
          updatedAt: new Date(),
          currentLeafId: null,
          messages: {
            m1: {
              id: "m1",
              role: "user",
              content: "Hi",
              parentId: null,
              childrenIds: [],
              createdAt: new Date(),
              metadata: null,
            } as never,
          },
        },
      },
    });

    useAppStore
      .getState()
      .updateMessageAttachments("c1", "m1", [makeAttachment("att-1")]);

    const updated = useAppStore.getState().chats.c1.messages.m1.attachments;
    expect(updated).toEqual([]);
  });
});

describe("ChatSlice — resetChatState", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("clears chats but leaves other slices untouched", () => {
    createChatInStore("proj-1", "asst-1");
    useAppStore.setState((s) => ({ projects: [{ id: "p1" } as never] }));
    expect(Object.keys(useAppStore.getState().chats)).toHaveLength(1);

    useAppStore.getState().resetChatState();

    expect(useAppStore.getState().chats).toEqual({});
    expect(useAppStore.getState().projects).toEqual([{ id: "p1" }]);
  });
});

describe("ChatSlice — Result failure & catch normalization", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("rolls back and throws when deleteMessageAction returns { ok: false }", async () => {
    const { deleteMessage: deleteMsgAction } = await import(
      "@/actions/chats/delete-message"
    );
    vi.mocked(deleteMsgAction)
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Denied" },
      } as never)
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "" },
      } as never);

    const chatId = createChatInStore();
    useAppStore.getState().addMessage(chatId, {
      role: "user",
      content: "Hello",
      parentId: null,
      id: "msg-1",
    });

    await expect(
      useAppStore.getState().deleteMessageDb(chatId, "msg-1"),
    ).rejects.toThrow("Denied");
    expect(useAppStore.getState().chats[chatId].messages["msg-1"]).toBeDefined();

    await expect(
      useAppStore.getState().deleteMessageDb(chatId, "msg-1"),
    ).rejects.toThrow("Failed to delete message");
    expect(useAppStore.getState().chats[chatId].messages["msg-1"]).toBeDefined();
  });

  it("returns { ok: false, error: { code: INTERNAL } } when renameChatDb, moveChatDb, deleteChatDb, or setKnowledgebaseDb throws", async () => {
    const { renameChat } = await import("@/actions/chats/rename-chat");
    const { moveChat } = await import("@/actions/chats/move-chat");
    const { deleteChat } = await import("@/actions/chats/delete-chat");
    const { updateChatKnowledgebase } = await import(
      "@/actions/chats/update-chat-knowledgebase"
    );

    vi.mocked(renameChat).mockRejectedValueOnce(new Error("Rename net fail"));
    vi.mocked(moveChat).mockRejectedValueOnce("non-error throw");
    vi.mocked(deleteChat).mockRejectedValueOnce(new Error("Delete net fail"));
    vi.mocked(updateChatKnowledgebase).mockRejectedValueOnce(
      new Error("KB net fail"),
    );

    const chatId = createChatInStore();

    await expect(
      useAppStore.getState().renameChatDb(chatId, "New"),
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "INTERNAL",
        message: "Rename net fail",
        ref: expect.any(String),
      },
    });
    await expect(
      useAppStore.getState().moveChatDb(chatId, "proj-2"),
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "INTERNAL",
        message: "Failed to move chat",
        ref: expect.any(String),
      },
    });
    await expect(
      useAppStore.getState().deleteChatDb(chatId),
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "INTERNAL",
        message: "Delete net fail",
        ref: expect.any(String),
      },
    });
    await expect(
      useAppStore.getState().setKnowledgebaseDb(chatId, "kb-1"),
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "INTERNAL",
        message: "KB net fail",
        ref: expect.any(String),
      },
    });
  });

  it("upsertChats skips empty arrays and merges incoming chats", () => {
    useAppStore.getState().upsertChats([]);
    expect(useAppStore.getState().chats).toEqual({});

    const now = new Date();
    useAppStore.getState().upsertChats([
      {
        id: "c-up-1",
        title: "Upserted 1",
        updatedAt: now,
        currentLeafId: null,
        messages: {},
      },
    ]);
    expect(useAppStore.getState().chats["c-up-1"].title).toBe("Upserted 1");
  });

  describe("forkChatDb & duplicateChatDb", () => {
    it("forkChatDb inserts new chat on success, returns failure on error, and catches rejections", async () => {
      const { forkChat } = await import("@/actions/chats/fork-chat");
      const now = new Date();
      const row = {
        id: "forked-1",
        title: "Forked Chat",
        projectId: null,
        knowledgebaseId: null,
        forkedFromChatId: "root-1",
        forkedFromMessageId: "msg-1",
        forkPointMessageId: "msg-1",
        forkGroupId: "grp-1",
        userId: "u-1",
        createdAt: now,
        updatedAt: now,
      };

      vi.mocked(forkChat).mockResolvedValueOnce({ ok: true, value: row });
      const resOk = await useAppStore
        .getState()
        .forkChatDb("root-1", "msg-1", "Forked Chat");
      expect(resOk).toEqual({ ok: true, value: row });
      expect(useAppStore.getState().chats["forked-1"]?.title).toBe(
        "Forked Chat",
      );

      vi.mocked(forkChat).mockResolvedValueOnce({
        ok: false,
        error: { code: "BAD_REQUEST", message: "Cannot fork", ref: "r1" },
      });
      const resFail = await useAppStore
        .getState()
        .forkChatDb("root-1", "msg-1");
      expect(resFail).toEqual({
        ok: false,
        error: { code: "BAD_REQUEST", message: "Cannot fork", ref: "r1" },
      });

      vi.mocked(forkChat).mockRejectedValueOnce(new Error("Fork net fail"));
      const resThrow = await useAppStore
        .getState()
        .forkChatDb("root-1", "msg-1");
      expect(resThrow).toEqual({
        ok: false,
        error: {
          code: "INTERNAL",
          message: "Fork net fail",
          ref: expect.any(String),
        },
      });
    });

    it("duplicateChatDb inserts new chat on success, returns failure on error, and catches rejections", async () => {
      const { duplicateChat } = await import("@/actions/chats/duplicate-chat");
      const now = new Date();
      const row = {
        id: "dup-1",
        title: "Duplicated Chat",
        projectId: null,
        knowledgebaseId: null,
        forkedFromChatId: null,
        forkedFromMessageId: null,
        forkPointMessageId: null,
        forkGroupId: null,
        userId: "u-1",
        createdAt: now,
        updatedAt: now,
      };

      vi.mocked(duplicateChat).mockResolvedValueOnce({ ok: true, value: row });
      const resOk = await useAppStore
        .getState()
        .duplicateChatDb("root-1", "Duplicated Chat");
      expect(resOk).toEqual({ ok: true, value: row });
      expect(useAppStore.getState().chats["dup-1"]?.title).toBe(
        "Duplicated Chat",
      );

      vi.mocked(duplicateChat).mockResolvedValueOnce({
        ok: false,
        error: { code: "BAD_REQUEST", message: "Cannot dup", ref: "r2" },
      });
      const resFail = await useAppStore
        .getState()
        .duplicateChatDb("root-1");
      expect(resFail).toEqual({
        ok: false,
        error: { code: "BAD_REQUEST", message: "Cannot dup", ref: "r2" },
      });

      vi.mocked(duplicateChat).mockRejectedValueOnce(new Error("Dup net fail"));
      const resThrow = await useAppStore
        .getState()
        .duplicateChatDb("root-1");
      expect(resThrow).toEqual({
        ok: false,
        error: {
          code: "INTERNAL",
          message: "Dup net fail",
          ref: expect.any(String),
        },
      });
    });
  });

  describe("deleteChatFileDb", () => {
    it("returns undefined when chat or message does not exist", async () => {
      const res = await useAppStore.getState().deleteChatFileDb("missing-chat", {
        messageId: "m1",
        attachmentId: "a1",
      });
      expect(res).toBeUndefined();
    });

    it("optimistically removes attachment and scrubs metadata/content, and rolls back on failure", async () => {
      const { deleteChatFile } = await import("@/actions/chats/delete-chat-file");
      const chatId = "chat-file-del-1";
      useAppStore.getState().upsertChat({
        id: chatId,
        title: "Files Test",
        userId: "user-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: null,
        currentLeafId: "m1",
        createdAt: new Date(),
        updatedAt: new Date(),
        messages: {
          m1: {
            id: "m1",
            chatId,
            parentId: null,
            childrenIds: [],
            role: "assistant",
            content: "See [report.pdf](https://cdn.example.com/report.pdf?sig=1)",
            metadata: JSON.stringify({
              toolResults: [
                {
                  toolCallId: "tc-1",
                  toolName: "gen_pdf",
                  result: { attachmentId: "a1", s3Persisted: true },
                },
              ],
            }),
            attachments: [
              {
                id: "a1",
                name: "report.pdf",
                type: "document",
                mimeType: "application/pdf",
                sizeBytes: 1024,
              },
              {
                id: "a2",
                name: "keep.png",
                type: "image",
                mimeType: "image/png",
                sizeBytes: 512,
              },
            ],
            createdAt: new Date(),
          },
        },
      });

      vi.mocked(deleteChatFile).mockResolvedValueOnce({
        ok: true,
        value: {
          freedBytes: 1024,
          metadata: null,
          content: "See report.pdf (deleted)",
          metadataChanged: true,
          contentChanged: true,
        },
      });

      const okRes = await useAppStore.getState().deleteChatFileDb(chatId, {
        messageId: "m1",
        attachmentId: "a1",
        url: "https://cdn.example.com/report.pdf?sig=2",
      });
      expect(okRes?.ok).toBe(true);
      const afterOk = useAppStore.getState().chats[chatId].messages.m1;
      expect(afterOk.attachments?.map((a) => a.id)).toEqual(["a2"]);
      expect(afterOk.content).toBe("See report.pdf (deleted)");

      // Failure rollback
      vi.mocked(deleteChatFile).mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found", ref: "r1" },
      });
      const failRes = await useAppStore.getState().deleteChatFileDb(chatId, {
        messageId: "m1",
        attachmentId: "a2",
      });
      expect(failRes?.ok).toBe(false);
      expect(
        useAppStore.getState().chats[chatId].messages.m1.attachments?.map(
          (a) => a.id,
        ),
      ).toEqual(["a2"]);

      // Throw rollback
      vi.mocked(deleteChatFile).mockRejectedValueOnce(new Error("Boom"));
      const throwRes = await useAppStore.getState().deleteChatFileDb(chatId, {
        messageId: "m1",
        attachmentId: "a2",
      });
      expect(throwRes?.ok).toBe(false);
      expect(
        useAppStore.getState().chats[chatId].messages.m1.attachments?.map(
          (a) => a.id,
        ),
      ).toEqual(["a2"]);
    });

    it("handles url-only deletion and messages with undefined attachments/metadata", async () => {
      const { deleteChatFile } = await import("@/actions/chats/delete-chat-file");
      const chatId = "chat-file-del-2";
      useAppStore.getState().upsertChat({
        id: chatId,
        title: "URL Only",
        userId: "user-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: null,
        currentLeafId: "m1",
        createdAt: new Date(),
        updatedAt: new Date(),
        messages: {
          m1: {
            id: "m1",
            chatId,
            parentId: null,
            childrenIds: [],
            role: "assistant",
            content: "Link https://cdn.example.com/a.pdf",
            createdAt: new Date(),
          },
        },
      });

      vi.mocked(deleteChatFile).mockResolvedValueOnce({
        ok: true,
        value: {
          freedBytes: 0,
          metadata: null,
          content: "Link [deleted]",
          metadataChanged: false,
          contentChanged: true,
        },
      });

      const res = await useAppStore.getState().deleteChatFileDb(chatId, {
        messageId: "m1",
        url: "https://cdn.example.com/a.pdf",
      });
      expect(res?.ok).toBe(true);
      expect(useAppStore.getState().chats[chatId].messages.m1.content).toBe(
        "Link [deleted]",
      );

      vi.mocked(deleteChatFile).mockResolvedValueOnce({
        ok: true,
        value: {
          freedBytes: 0,
          metadata: null,
          content: "Link [deleted]",
          metadataChanged: false,
          contentChanged: false,
        },
      });
      const resAtt = await useAppStore.getState().deleteChatFileDb(chatId, {
        messageId: "m1",
        attachmentId: "missing-att",
      });
      expect(resAtt?.ok).toBe(true);
    });

    it("scrubs duplicate URLs across messages and preserves concurrent sibling edits on rollback", async () => {
      const { deleteChatFile } = await import("@/actions/chats/delete-chat-file");
      const chatId = "chat-file-del-concurrent";
      useAppStore.getState().upsertChat({
        id: chatId,
        title: "Concurrent",
        userId: "user-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: null,
        currentLeafId: "m2",
        createdAt: new Date(),
        updatedAt: new Date(),
        messages: {
          m1: {
            id: "m1",
            chatId,
            parentId: null,
            childrenIds: ["m2"],
            role: "assistant",
            content: "First https://cdn.example.com/dup.pdf?sig=1",
            createdAt: new Date(),
          },
          m2: {
            id: "m2",
            chatId,
            parentId: "m1",
            childrenIds: [],
            role: "assistant",
            content: "Second https://cdn.example.com/dup.pdf?sig=2",
            createdAt: new Date(),
          },
          m3: {
            id: "m3",
            chatId,
            parentId: "m2",
            childrenIds: [],
            role: "user",
            content: "Original sibling",
            createdAt: new Date(),
          },
        },
      });

      let resolveDelete!: (value: unknown) => void;
      vi.mocked(deleteChatFile).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDelete = resolve;
          }) as never,
      );

      const pending = useAppStore.getState().deleteChatFileDb(chatId, {
        messageId: "m1",
        url: "https://cdn.example.com/dup.pdf?sig=9",
      });

      // Optimistic scrub touched m1 and m2, leaving m3 untouched
      expect(useAppStore.getState().chats[chatId].messages.m1.content).toBe(
        "First [deleted]",
      );
      expect(useAppStore.getState().chats[chatId].messages.m2.content).toBe(
        "Second [deleted]",
      );

      // Concurrent edit to sibling m3 while delete is in flight
      useAppStore.setState((state) => ({
        chats: {
          ...state.chats,
          [chatId]: {
            ...state.chats[chatId],
            messages: {
              ...state.chats[chatId].messages,
              m3: {
                ...state.chats[chatId].messages.m3,
                content: "Concurrent update",
              },
            },
          },
        },
      }));

      resolveDelete({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found", ref: "r2" },
      });
      await pending;

      // m1 & m2 rolled back; m3 concurrent edit preserved
      expect(useAppStore.getState().chats[chatId].messages.m1.content).toBe(
        "First https://cdn.example.com/dup.pdf?sig=1",
      );
      expect(useAppStore.getState().chats[chatId].messages.m2.content).toBe(
        "Second https://cdn.example.com/dup.pdf?sig=2",
      );
      expect(useAppStore.getState().chats[chatId].messages.m3.content).toBe(
        "Concurrent update",
      );
    });

    it("skips rollback safely when chat or message is deleted while request is in flight", async () => {
      const { deleteChatFile } = await import("@/actions/chats/delete-chat-file");
      const chatId = "chat-file-del-gone";
      useAppStore.getState().upsertChat({
        id: chatId,
        title: "Gone",
        userId: "user-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: null,
        currentLeafId: "m1",
        createdAt: new Date(),
        updatedAt: new Date(),
        messages: {
          m1: {
            id: "m1",
            chatId,
            parentId: null,
            childrenIds: [],
            role: "assistant",
            content: "Link https://cdn.example.com/gone.pdf",
            createdAt: new Date(),
          },
        },
      });

      // Message removed before failure resolves
      let resolveMsgRemoved!: (value: unknown) => void;
      vi.mocked(deleteChatFile).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveMsgRemoved = resolve;
          }) as never,
      );
      const p1 = useAppStore.getState().deleteChatFileDb(chatId, {
        messageId: "m1",
        url: "https://cdn.example.com/gone.pdf",
      });
      useAppStore.setState((state) => {
        const rest = { ...state.chats[chatId].messages };
        delete rest.m1;
        return {
          chats: {
            ...state.chats,
            [chatId]: { ...state.chats[chatId], messages: rest },
          },
        };
      });
      resolveMsgRemoved({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found", ref: "r3" },
      });
      await p1;
      expect(useAppStore.getState().chats[chatId].messages.m1).toBeUndefined();

      // Re-add message, then remove entire chat before failure resolves
      useAppStore.setState((state) => ({
        chats: {
          ...state.chats,
          [chatId]: {
            ...state.chats[chatId],
            messages: {
              m1: {
                id: "m1",
                chatId,
                parentId: null,
                childrenIds: [],
                role: "assistant",
                content: "Link https://cdn.example.com/gone2.pdf",
                createdAt: new Date(),
              },
            },
          },
        },
      }));
      let resolveChatRemoved!: (value: unknown) => void;
      vi.mocked(deleteChatFile).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveChatRemoved = resolve;
          }) as never,
      );
      const p2 = useAppStore.getState().deleteChatFileDb(chatId, {
        messageId: "m1",
        url: "https://cdn.example.com/gone2.pdf",
      });
      useAppStore.setState((state) => {
        const rest = { ...state.chats };
        delete rest[chatId];
        return { chats: rest };
      });
      resolveChatRemoved({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found", ref: "r4" },
      });
      await p2;
      expect(useAppStore.getState().chats[chatId]).toBeUndefined();
    });
  });

  describe("loadSharedChats", () => {
    it("stores shared chats on success, sets loadError on failure or throw, and clears on reset", async () => {
      const sharedRow = {
        id: "shared-1",
        title: "Shared Chat",
        createdAt: new Date(),
        updatedAt: new Date(),
        userId: "owner-1",
        projectId: null,
        agentId: null,
        workflowId: null,
        knowledgebaseId: null,
        currentLeafId: null,
        forkedFromChatId: null,
        forkedFromMessageId: null,
        forkPointMessageId: null,
        forkGroupId: null,
        access: { role: "viewer" as const, ownerId: "owner-1", ownerName: "Alex" },
      };

      vi.mocked(listSharedChatsAction).mockResolvedValueOnce({
        ok: true,
        value: [sharedRow],
      });
      await useAppStore.getState().loadSharedChats();
      expect(useAppStore.getState().sharedChats).toEqual([sharedRow]);
      expect(useAppStore.getState().loadError).toBeNull();

      vi.mocked(listSharedChatsAction).mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "Boom", ref: "r1" },
      });
      await useAppStore.getState().loadSharedChats();
      expect(useAppStore.getState().loadError).toBe("Failed to load sharedChats");

      vi.mocked(listSharedChatsAction).mockRejectedValueOnce(new Error("Network"));
      await useAppStore.getState().loadSharedChats();
      expect(useAppStore.getState().loadError).toBe("Failed to load sharedChats");

      useAppStore.getState().resetChatState();
      expect(useAppStore.getState().sharedChats).toEqual([]);
    });
  });
});
