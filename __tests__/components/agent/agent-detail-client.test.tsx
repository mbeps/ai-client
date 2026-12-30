import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentDetailClient } from "@/components/agent/agent-detail-client";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import { BUILT_IN_KB_READER_ID } from "@/config/built-in-agents";
import { ROUTES } from "@/config/routes";
import type { Agent } from "@/types/agent/agent";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  notFound: vi.fn(() => { throw new Error("Agent not found"); }),
  loadAgents: vi.fn(),
  removeAgent: vi.fn(),
  createChat: vi.fn(),
  deleteAgent: vi.fn(),
  hydration: vi.fn(),
  detailRefresh: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  store: { agents: [] as Agent[], skills: [], mcpServers: [] },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  notFound: mocks.notFound,
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: mocks.success } }));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (select: (state: typeof mocks.store & {
    loadAgents: typeof mocks.loadAgents;
    deleteAgent: typeof mocks.removeAgent;
  }) => unknown) => select({ ...mocks.store, loadAgents: mocks.loadAgents, deleteAgent: mocks.removeAgent }),
}));
vi.mock("@/actions/agents/delete-agent", () => ({ deleteAgent: mocks.deleteAgent }));
vi.mock("@/hooks/chat/use-create-chat", () => ({ useCreateChat: () => mocks.createChat }));
vi.mock("@/hooks/use-resource-hydration", () => ({ useResourceHydration: mocks.hydration }));
vi.mock("@/hooks/use-entity-detail-refresh", () => ({ useEntityDetailRefresh: mocks.detailRefresh }));
vi.mock("@/components/shared/markdown-tab-editor", () => ({ MarkdownTabEditor: () => null }));
vi.mock("@/components/agent/use-agent-editor", () => ({ useAgentEditor: () => ({ saving: false }) }));
vi.mock("@/components/agent/agent-config-tabs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/agent/agent-config-tabs")>()),
  AgentConfigTabPanels: ({ disabled }: { disabled: boolean }) => (
    <output aria-label="Configuration access">{disabled ? "Read-only" : "Editable"}</output>
  ),
}));
vi.mock("@/components/sharing/sharing-panel", () => ({
  SharingPanel: () => <p>Sharing settings</p>,
}));
vi.mock("@/components/sharing/shared-resource-banner", () => ({
  SharedResourceBanner: ({ onLeft }: { onLeft: () => void }) => (
    <button type="button" onClick={onLeft}>Complete leave share</button>
  ),
}));
vi.mock("@/hooks/chat/use-entity-chats", () => ({
  useEntityChats: (match: (chat: { agentId: string }) => boolean) => (
    [{ agentId: "agent-1" }, { agentId: "other" }].filter(match)
  ),
}));
vi.mock("@/components/shared/entity-chats-tab", () => ({
  EntityChatsTab: ({ filteredChats }: { filteredChats: unknown[] }) => (
    <p>{filteredChats.length} matching chats</p>
  ),
}));

const agent: Agent = {
  id: "agent-1", userId: "owner", name: "Summarizer", description: "Summarizes documents",
  prompt: "", subagentPrompt: "", modelId: null, knowledgebaseIds: [], tools: [],
  skillMode: "dynamic", skillIds: [], promptMode: "all", promptIds: [], subagentIds: [],
  guardrails: DEFAULT_AGENT_GUARDRAILS, createdAt: new Date(0), updatedAt: new Date(0),
};

function renderAgent(options: { agentId?: string; initialAgent?: Agent; tab?: string } = {}) {
  const { agentId = agent.id, initialAgent, tab = "" } = options;
  return render(<AgentDetailClient agentId={agentId} initialAgent={initialAgent} />, {
    wrapper: ({ children }) => <NuqsTestingAdapter searchParams={{ tab }}>{children}</NuqsTestingAdapter>,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.store.agents = [];
  mocks.hydration.mockReturnValue({ isLoading: false });
  mocks.detailRefresh.mockReturnValue(false);
  mocks.loadAgents.mockResolvedValue(undefined);
});

describe("AgentDetailClient", () => {
  it.each(["hydration", "refresh"])("keeps the skeleton while waiting for %s", (phase) => {
    mocks.hydration.mockReturnValue({ isLoading: phase === "hydration" });
    mocks.detailRefresh.mockReturnValue(phase === "refresh");
    renderAgent();
    expect(screen.getByTestId("entity-detail-skeleton")).toBeInTheDocument();
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("uses the not-found route after loading and refresh finish", () => {
    expect(() => renderAgent()).toThrow("Agent not found");
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it("uses the store's newer agent and opens an agent-specific chat", () => {
    mocks.store.agents = [{ ...agent, name: "Current name" }];
    renderAgent({ initialAgent: agent, tab: "unknown" });
    expect(screen.getByRole("heading", { name: "Current name" })).toBeInTheDocument();
    expect(screen.getByText("1 matching chats")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Sharing" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Danger Zone" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New Chat" }));
    expect(mocks.createChat).toHaveBeenCalledExactlyOnceWith("New Chat", undefined, agent.id);
  });

  it.each([
    { role: "viewer", tab: "danger", canChat: false, access: "Read-only" },
    { role: "editor", tab: "sharing", canChat: true, access: "Editable" },
  ] as const)("applies the $role permissions even when opening an owner-only tab URL", ({ role, tab, canChat, access }) => {
    renderAgent({ initialAgent: { ...agent, access: { role, ownerId: "owner", ownerName: "Owner" } }, tab });
    expect(screen.getByText("1 matching chats")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Danger Zone" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Sharing" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Subagents" })).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Configuration access" })).toHaveTextContent(access);
    expect(Boolean(screen.queryByRole("button", { name: "New Chat" }))).toBe(canChat);
    fireEvent.click(screen.getByRole("button", { name: "Complete leave share" }));
    expect(mocks.loadAgents).toHaveBeenCalledOnce();
    expect(mocks.push).toHaveBeenCalledWith(ROUTES.AGENTS.path);
  });

  it.each([
    ["builtin:researcher", "Researcher", "You can chat with this agent directly", true],
    [BUILT_IN_KB_READER_ID, "KB Reader", "cannot be edited, deleted, or chatted with directly", false],
  ] as const)("shows the correct built-in restrictions for %s", (agentId, name, explanation, canChat) => {
    renderAgent({ agentId });
    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(explanation);
    expect(screen.queryByRole("tab", { name: "Danger Zone" })).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Configuration access" })).toHaveTextContent("Read-only");
    expect(Boolean(screen.queryByRole("button", { name: "New Chat" }))).toBe(canChat);
  });

  it("retains an agent after three failure shapes, then updates the store after confirmation", async () => {
    const pending = Promise.withResolvers<{ ok: true; value: undefined }>();
    mocks.deleteAgent.mockResolvedValueOnce({ ok: false, error: { message: "Delete denied" } })
      .mockResolvedValueOnce({ ok: false, error: { message: "" } })
      .mockRejectedValueOnce(new Error("Connection failed"))
      .mockReturnValueOnce(pending.promise);

    renderAgent({ initialAgent: agent, tab: "danger" });
    function beginDelete() {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      const dialog = screen.getByRole("alertdialog", { name: "Delete Agent" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      return dialog;
    }
    for (const message of ["Delete denied", "Failed to delete agent", "Failed to delete agent"]) {
      const dialog = beginDelete();
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      expect(mocks.error).toHaveBeenLastCalledWith(message);
    }
    expect(mocks.removeAgent).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();

    const dialog = beginDelete();
    expect(within(dialog).getByRole("button", { name: "Deleting..." })).toBeDisabled();
    await act(async () => pending.resolve({ ok: true, value: undefined }));
    expect(mocks.deleteAgent).toHaveBeenCalledTimes(4);
    expect(mocks.removeAgent).toHaveBeenCalledExactlyOnceWith(agent.id);
    expect(mocks.loadAgents).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledWith("Agent deleted");
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith(ROUTES.AGENTS.path);
  });
});
