import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import {
  clearHydrationState,
  hydratedResources,
  inFlightHydrations,
} from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";

// Safety-net mocks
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

// Mock all server actions that entity slice uses
vi.mock("@/actions/projects/list-projects", () => ({
  listProjects: vi.fn(),
}));
vi.mock("@/actions/agents/list-agents", () => ({
  listAgents: vi.fn(),
}));
vi.mock("@/actions/prompts/list-prompts", () => ({
  listPrompts: vi.fn(),
}));
vi.mock("@/actions/mcp-servers/list-mcp-servers", () => ({
  listMcpServers: vi.fn(),
}));
vi.mock("@/actions/mcp-servers/list-public-mcp-servers", () => ({
  listPublicMcpServers: vi.fn(),
}));
vi.mock("@/actions/workflows/list-workflows", () => ({
  listWorkflows: vi.fn(),
}));
vi.mock("@/actions/user-settings/get-user-settings", () => ({
  getUserSettings: vi.fn(),
}));
vi.mock("@/actions/mcp/discover-all-prompts", () => ({
  discoverAllPrompts: vi.fn(),
}));

// Chat slice stubs
vi.mock("@/actions/chats/create-chat", () => ({
  createChat: vi.fn(),
}));
vi.mock("@/actions/chats/delete-chat", () => ({
  deleteChat: vi.fn(),
}));
vi.mock("@/actions/chats/rename-chat", () => ({
  renameChat: vi.fn(),
}));
vi.mock("@/actions/chats/move-chat", () => ({
  moveChat: vi.fn(),
}));
vi.mock("@/actions/chats/delete-message", () => ({
  deleteMessage: vi.fn(),
}));
vi.mock("@/actions/chats/update-current-leaf", () => ({
  updateCurrentLeaf: vi.fn(),
}));
vi.mock("@/actions/chats/update-message-metadata", () => ({
  updateMessageMetadata: vi.fn(),
}));
vi.mock("@/actions/chats/update-chat-knowledgebase", () => ({
  updateChatKnowledgebase: vi.fn(),
}));

import { listProjects } from "@/actions/projects/list-projects";

const RESET_STATE = {
  chats: {},
  projects: [],
  agents: [],
  prompts: [],
  userSettings: null,
  mcpServers: [],
  publicMcpServers: [],
  workflows: [],
  mcpPrompts: [],
};

beforeEach(() => {
  useAppStore.setState(RESET_STATE);
  hydratedResources.clear();
  vi.clearAllMocks();
});

describe("useResourceHydration", () => {
  it("T5.6/T5.7: calls loadProjects when projects is empty", async () => {
    vi.mocked(listProjects).mockResolvedValueOnce([]);
    renderHook(() => useResourceHydration(["projects"]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(vi.mocked(listProjects)).toHaveBeenCalledTimes(1);
  });

  it("T5.7: does NOT call loadProjects again when already hydrated (empty result)", async () => {
    vi.mocked(listProjects).mockResolvedValue([]);

    // First mount - loads (returns empty)
    const { unmount } = renderHook(() => useResourceHydration(["projects"]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(vi.mocked(listProjects)).toHaveBeenCalledTimes(1);
    unmount();

    // Second mount - should NOT load again (already hydrated)
    renderHook(() => useResourceHydration(["projects"]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(vi.mocked(listProjects)).toHaveBeenCalledTimes(1); // still 1, not 2
  });

  it("T5.4 gap: re-fetches after hydratedResources.clear() (simulates sign-out + re-login)", async () => {
    vi.mocked(listProjects).mockResolvedValue([]);

    // First mount — loads and hydrates
    const { unmount } = renderHook(() => useResourceHydration(["projects"]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(vi.mocked(listProjects)).toHaveBeenCalledTimes(1);
    unmount();

    // Simulate signOut clearing the set
    hydratedResources.clear();

    // Second mount — should re-fetch because hydratedResources was cleared
    renderHook(() => useResourceHydration(["projects"]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(vi.mocked(listProjects)).toHaveBeenCalledTimes(2);
  });

  it("handles loader failure and removes resource from loading state", async () => {
    hydratedResources.clear();
    useAppStore.setState({
      loadProjects: vi.fn().mockRejectedValue(new Error("Boom")),
    });

    const { result } = renderHook(() => useResourceHydration(["projects"]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(hydratedResources.has("projects")).toBe(false);
    expect(result.current.isLoading).toBe(false);
  });

  it("logs error via getLogger when resource loader throws", async () => {
    hydratedResources.clear();
    const { getLogger } = await import("@/lib/logger");
    const spy = vi
      .spyOn(getLogger(["app", "hydration"]), "error")
      .mockImplementation(() => {});

    useAppStore.setState({
      loadProjects: vi.fn().mockRejectedValue(new Error("Network failure")),
    });

    renderHook(() => useResourceHydration(["projects"]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining("Failed to load projects"),
      expect.objectContaining({ error: expect.any(Error) }),
    );
    spy.mockRestore();
  });

  it("handles mcpPrompts special case loader", async () => {
    const { discoverAllPrompts } = await import("@/actions/mcp/discover-all-prompts");
    vi.mocked(discoverAllPrompts).mockResolvedValueOnce({
      ok: true,
      value: { prompts: [], failedCount: 0 },
    });

    renderHook(() => useResourceHydration(["mcpPrompts"]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(hydratedResources.has("mcpPrompts")).toBe(true);
  });

  it("skips a resource whose store loader is not a function", async () => {
    hydratedResources.clear();
    // loadProjects is replaced with a non-callable value, so the
    // `typeof loader === "function"` guard rejects it.
    useAppStore.setState({ loadProjects: "not-a-function" as any });

    const { result } = renderHook(() => useResourceHydration(["projects"]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    // The guard short-circuits and clears loadingResources, so the resource is
    // never hydrated and the hook does not get stuck in loading state.
    expect(hydratedResources.has("projects")).toBe(false);
    expect(result.current.loadingResources).toEqual([]);
    expect(result.current.isLoading).toBe(false);
  });

  it("does not add resource to hydratedResources when store loadError is non-null", async () => {
    hydratedResources.clear();
    useAppStore.setState({
      loadProjects: vi.fn().mockImplementation(async () => {
        useAppStore.setState({ loadError: "Failed to load projects" });
      }),
    });

    renderHook(() => useResourceHydration(["projects"]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(hydratedResources.has("projects")).toBe(false);
  });

  it("allows a successful resource to hydrate even if another resource has an active loadError", async () => {
    hydratedResources.clear();
    useAppStore.setState({
      loadError: "Failed to load assistants",
      loadProjects: vi.fn().mockResolvedValue(undefined),
    });

    renderHook(() => useResourceHydration(["projects"]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(hydratedResources.has("projects")).toBe(true);
  });

  it("allows mcpServers to hydrate when publicMcpServers has an active loadError (substring collision bug)", async () => {
    hydratedResources.clear();
    useAppStore.setState({
      loadError: "Failed to load publicMcpServers",
      loadMcpServers: vi.fn().mockResolvedValue(undefined),
    });

    renderHook(() => useResourceHydration(["mcpServers"]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(hydratedResources.has("mcpServers")).toBe(true);
  });

  it("handles empty resources array gracefully", async () => {
    const { result } = renderHook(() => useResourceHydration([]));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadingResources).toEqual([]);
  });

  it("deduplicates concurrent sibling hydrations via module-level in-flight map", async () => {
    hydratedResources.clear();
    let resolveLoad!: (ok: boolean) => void;
    const loadProjects = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    useAppStore.setState({ loadProjects });

    renderHook(() => useResourceHydration(["projects"]));
    renderHook(() => useResourceHydration(["projects"]));

    expect(loadProjects).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveLoad(true);
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(hydratedResources.has("projects")).toBe(true);
  });

  it("does not add resource to hydratedResources when loader returns false and retries on remount", async () => {
    clearHydrationState();
    const loadProjects = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    useAppStore.setState({ loadProjects });

    const { unmount } = renderHook(() => useResourceHydration(["projects"]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(hydratedResources.has("projects")).toBe(false);
    unmount();

    renderHook(() => useResourceHydration(["projects"]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(loadProjects).toHaveBeenCalledTimes(2);
    expect(hydratedResources.has("projects")).toBe(true);
  });

  it("sibling success does not mask sibling failure when both load concurrently", async () => {
    clearHydrationState();
    const loadProjects = vi.fn().mockResolvedValueOnce(false);
    const loadAgents = vi.fn().mockResolvedValueOnce(true);
    useAppStore.setState({ loadProjects, loadAgents, loadError: null });

    renderHook(() => useResourceHydration(["projects", "agents"]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(hydratedResources.has("agents")).toBe(true);
    expect(hydratedResources.has("projects")).toBe(false);
  });

  it("discards stale mid-flight hydration when clearHydrationState() runs and preserves newer epoch inFlightHydrations", async () => {
    clearHydrationState();
    let resolveOld!: (ok: boolean) => void;
    const loadProjects = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockImplementationOnce(
        () => new Promise<boolean>(() => {}), // stays pending in new epoch
      );
    useAppStore.setState({ loadProjects });

    renderHook(() => useResourceHydration(["projects"]));
    expect(inFlightHydrations.has("projects")).toBe(true);

    // Simulate sign-out / account switch
    clearHydrationState();
    expect(inFlightHydrations.has("projects")).toBe(false);

    // Start new epoch load before old resolves
    renderHook(() => useResourceHydration(["projects"]));
    const newEntry = inFlightHydrations.get("projects");
    expect(newEntry).toBeDefined();

    await act(async () => {
      resolveOld(true);
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(hydratedResources.has("projects")).toBe(false);
    expect(inFlightHydrations.get("projects")).toBe(newEntry);
  });
});
