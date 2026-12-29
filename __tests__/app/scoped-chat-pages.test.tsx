import { beforeEach, describe, expect, it, vi } from "vitest";
import { notFound, redirect } from "next/navigation";
import { ROUTES } from "@/config/routes";

const mockGetChat = vi.hoisted(() => vi.fn());
const mockBuildChatFromRows = vi.hoisted(() => vi.fn());

const mockNotFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
const mockRedirect = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
);

vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
  redirect: mockRedirect,
}));

vi.mock("@/actions/chats/get-chat", () => ({
  getChat: mockGetChat,
}));

vi.mock("@/lib/chat/message-tree-utils", () => ({
  buildChatFromRows: mockBuildChatFromRows,
}));

vi.mock("@/components/chat/chat-page-client", () => ({
  ChatPageClient: ({ initialChat }: any) => <div data-testid="chat-client">{initialChat.id}</div>,
}));

import ProjectChatPage from "@/app/(main)/projects/[id]/[chatId]/page";
import AgentChatPage from "@/app/(main)/agents/[id]/[chatId]/page";

describe("Scoped Chat Pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([ProjectChatPage, AgentChatPage])("distinguishes auth and internal failures from not found", async (page) => {
    const input = { params: Promise.resolve({ id: "scope-1", chatId: "chat-1" }) };
    mockGetChat.mockResolvedValueOnce({ ok: false, error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
    await expect(page(input)).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.AUTH.LOGIN.path}`);
    mockGetChat.mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL", message: "Unavailable", ref: "abcd1234" } });
    await expect(page(input)).rejects.toThrow("Unavailable");
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  describe("ProjectChatPage", () => {
    it("calls notFound when getChat fails", async () => {
      mockGetChat.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not found" },
      });

      await expect(
        ProjectChatPage({
          params: Promise.resolve({ id: "proj-1", chatId: "chat-1" }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");

      expect(mockNotFound).toHaveBeenCalled();
    });

    it("redirects to standalone chat when chat.projectId !== id", async () => {
      mockGetChat.mockResolvedValueOnce({ ok: true, value: { id: "chat-1" } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-1",
        projectId: null, // unlinked from project
        assistantId: null,
      });

      await expect(
        ProjectChatPage({
          params: Promise.resolve({ id: "proj-1", chatId: "chat-1" }),
        }),
      ).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.CHATS.detail("chat-1")}`);

      expect(mockRedirect).toHaveBeenCalledWith(ROUTES.CHATS.detail("chat-1"));
      expect(mockNotFound).not.toHaveBeenCalled();
    });

    it("redirects to standalone chat when chat.projectId belongs to different project", async () => {
      mockGetChat.mockResolvedValueOnce({ ok: true, value: { id: "chat-1" } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-1",
        projectId: "proj-other",
        assistantId: null,
      });

      await expect(
        ProjectChatPage({
          params: Promise.resolve({ id: "proj-1", chatId: "chat-1" }),
        }),
      ).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.CHATS.detail("chat-1")}`);

      expect(mockRedirect).toHaveBeenCalledWith(ROUTES.CHATS.detail("chat-1"));
      expect(mockNotFound).not.toHaveBeenCalled();
    });

    it("renders ChatPageClient when chat.projectId matches id", async () => {
      mockGetChat.mockResolvedValueOnce({ ok: true, value: { id: "chat-1" } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-1",
        projectId: "proj-1",
        assistantId: null,
      });

      const element = await ProjectChatPage({
        params: Promise.resolve({ id: "proj-1", chatId: "chat-1" }),
      });

      expect(element).toBeTruthy();
      expect(mockRedirect).not.toHaveBeenCalled();
      expect(mockNotFound).not.toHaveBeenCalled();
    });
  });

  describe("AgentChatPage", () => {
    it("calls notFound when getChat fails", async () => {
      mockGetChat.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not found" },
      });

      await expect(
        AgentChatPage({
          params: Promise.resolve({ id: "asst-1", chatId: "chat-1" }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");

      expect(mockNotFound).toHaveBeenCalled();
    });

    it("redirects to standalone chat when chat.agentId !== id", async () => {
      mockGetChat.mockResolvedValueOnce({ ok: true, value: { id: "chat-1" } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-1",
        projectId: null,
        agentId: null,
        assistantId: null,
      });

      await expect(
        AgentChatPage({
          params: Promise.resolve({ id: "asst-1", chatId: "chat-1" }),
        }),
      ).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.CHATS.detail("chat-1")}`);

      expect(mockRedirect).toHaveBeenCalledWith(ROUTES.CHATS.detail("chat-1"));
      expect(mockNotFound).not.toHaveBeenCalled();
    });

    it("redirects to standalone chat when chat.agentId belongs to different agent", async () => {
      mockGetChat.mockResolvedValueOnce({ ok: true, value: { id: "chat-1" } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-1",
        projectId: null,
        agentId: "asst-other",
        assistantId: "asst-other",
      });

      await expect(
        AgentChatPage({
          params: Promise.resolve({ id: "asst-1", chatId: "chat-1" }),
        }),
      ).rejects.toThrow(`NEXT_REDIRECT:${ROUTES.CHATS.detail("chat-1")}`);

      expect(mockRedirect).toHaveBeenCalledWith(ROUTES.CHATS.detail("chat-1"));
      expect(mockNotFound).not.toHaveBeenCalled();
    });

    it("renders ChatPageClient when chat.agentId matches id", async () => {
      mockGetChat.mockResolvedValueOnce({ ok: true, value: { id: "chat-1" } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-1",
        projectId: null,
        agentId: "asst-1",
        assistantId: "asst-1",
      });

      const element = await AgentChatPage({
        params: Promise.resolve({ id: "asst-1", chatId: "chat-1" }),
      });

      expect(element).toBeTruthy();
      expect(mockRedirect).not.toHaveBeenCalled();
      expect(mockNotFound).not.toHaveBeenCalled();
    });

    it("renders ChatPageClient for URL-encoded built-in agent IDs", async () => {
      mockGetChat.mockResolvedValueOnce({ ok: true, value: { id: "chat-1" } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-1",
        projectId: null,
        agentId: "builtin:researcher",
        assistantId: "builtin:researcher",
      });

      const element = await AgentChatPage({
        params: Promise.resolve({
          id: "builtin%3Aresearcher",
          chatId: "chat-1",
        }),
      });

      expect(element).toBeTruthy();
      expect(mockRedirect).not.toHaveBeenCalled();
      expect(mockNotFound).not.toHaveBeenCalled();
    });

    it("calls notFound on malformed percent-encoded agent ID", async () => {
      await expect(
        AgentChatPage({
          params: Promise.resolve({ id: "%E0%A4%A", chatId: "chat-1" }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");

      expect(mockNotFound).toHaveBeenCalled();
      expect(mockGetChat).not.toHaveBeenCalled();
    });
  });
});
