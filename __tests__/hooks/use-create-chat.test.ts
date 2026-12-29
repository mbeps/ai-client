import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCreateChat } from "@/hooks/chat/use-create-chat";

// ─── Hoisted mock variables (must run before vi.mock factories) ────────────
const mockPush = vi.hoisted(() => vi.fn());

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

// ─── Mocks ──────────────────────────────────────────────────────────────
vi.mock("next/navigation", () => ({
  useRouter: vi.fn().mockReturnValue({ push: mockPush }),
}));

// Entity slice server actions (consumed transitively through useAppStore)
vi.mock("@/actions/chats/create-chat", () => ({ createChat: vi.fn() }));
vi.mock("@/actions/chats/delete-chat", () => ({ deleteChat: vi.fn() }));
vi.mock("@/actions/chats/rename-chat", () => ({ renameChat: vi.fn() }));
vi.mock("@/actions/chats/move-chat", () => ({ moveChat: vi.fn() }));
vi.mock("@/actions/chats/delete-message", () => ({
  deleteMessage: vi.fn(),
}));
vi.mock("@/actions/chats/update-current-leaf", () => ({
  updateCurrentLeaf: vi.fn(),
}));
vi.mock("@/actions/chats/update-message-metadata", () => ({
  updateMessageMetadata: vi.fn(),
}));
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

// ─── createChatDb mock via the store action ────────────────────────────────
import { useAppStore } from "@/lib/store/use-app-store";

const _NOW = new Date().toISOString();

// ─── Tests ─────────────────────────────────────────────────────────────────
describe("useCreateChat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a chat and navigates to the standalone chat URL", async () => {
    vi.spyOn(useAppStore.getState(), "createChatDb").mockResolvedValueOnce(
      { ok: true, value: "chat-abc" },
    );

    const { result } = renderHook(() => useCreateChat());

    let id: unknown;
    await act(async () => {
      id = await result.current("New Chat");
    });

    expect(id).toEqual({ ok: true, value: "chat-abc" });
    expect(mockPush).toHaveBeenCalledWith("/chats/chat-abc");
  });

  it("navigates to the project-scoped chat URL when projectId is provided", async () => {
    vi.spyOn(useAppStore.getState(), "createChatDb").mockResolvedValueOnce(
      { ok: true, value: "chat-def" },
    );

    const { result } = renderHook(() => useCreateChat());

    await act(async () => {
      await result.current("New Chat", "proj-1");
    });

    expect(mockPush).toHaveBeenCalledWith("/projects/proj-1/chat-def");
  });

  it("navigates to the agent-scoped chat URL when agentId is provided", async () => {
    vi.spyOn(useAppStore.getState(), "createChatDb").mockResolvedValueOnce(
      { ok: true, value: "chat-ghi" },
    );

    const { result } = renderHook(() => useCreateChat());

    await act(async () => {
      await result.current("New Chat", undefined, "agent-1");
    });

    expect(mockPush).toHaveBeenCalledWith("/agents/agent-1/chat-ghi");
  });

  it("uses 'New Chat' as the default title", async () => {
    const spy = vi
      .spyOn(useAppStore.getState(), "createChatDb")
      .mockResolvedValueOnce({ ok: true, value: "chat-xyz" });

    const { result } = renderHook(() => useCreateChat());

    await act(async () => {
      await result.current();
    });

    expect(spy).toHaveBeenCalledWith("New Chat", undefined, undefined);
  });

  it("returns a creation failure without navigating", async () => {
    const failure = {
      ok: false,
      error: { code: "INTERNAL", message: "Could not create chat" },
    } as const;
    vi.spyOn(useAppStore.getState(), "createChatDb").mockResolvedValueOnce(
      failure,
    );

    const { result } = renderHook(() => useCreateChat());

    await act(async () => {
      expect(await result.current()).toEqual(failure);
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("re-throws when createChatDb fails", async () => {
    vi.spyOn(useAppStore.getState(), "createChatDb").mockRejectedValueOnce(
      new Error("DB error"),
    );

    const { result } = renderHook(() => useCreateChat());

    await expect(
      act(async () => {
        await result.current("New Chat");
      }),
    ).rejects.toThrow("DB error");
  });

  it("deduplicates concurrent calls while a chat creation is in flight", async () => {
    let resolveCreate!: (result: { ok: true; value: string }) => void;
    const spy = vi
      .spyOn(useAppStore.getState(), "createChatDb")
      .mockImplementationOnce(
        () =>
          new Promise<{ ok: true; value: string }>((resolve) => {
            resolveCreate = resolve;
          }),
      );

    const { result } = renderHook(() => useCreateChat());

    let p1!: Promise<unknown>;
    let p2!: Promise<unknown>;
    act(() => {
      p1 = result.current("First");
      p2 = result.current("Second");
    });

    expect(p1).toBe(p2);
    expect(spy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCreate({ ok: true, value: "chat-shared" });
      await Promise.all([p1, p2]);
    });

    expect(await p1).toEqual({ ok: true, value: "chat-shared" });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith("/chats/chat-shared");
  });
});
