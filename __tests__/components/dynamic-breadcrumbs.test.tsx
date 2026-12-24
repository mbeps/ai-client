import { act, render, screen, waitFor } from "@testing-library/react";
import { format } from "date-fns";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/navigation
const mockPathname = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
}));

// Mock env
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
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

// Mock actions
const mockGetWorkflowRun = vi.fn();
vi.mock("@/actions/workflow-runs/get-workflow-run", () => ({
  getWorkflowRun: (...args: any[]) => mockGetWorkflowRun(...args),
}));

vi.mock("@/actions/skills/get-skill", () => ({
  getSkill: vi.fn().mockResolvedValue({
    ok: true,
    value: {
      id: "d6359b3d-89a8-48ce-bcde-6ddced6aa746",
      name: "ai-sdk-nextjs",
      displayName: "AI SDK NextJS",
    },
  }),
}));

const mockListProviders = vi.fn();
vi.mock("@/actions/models/list-models", () => ({
  listModels: vi.fn().mockResolvedValue({ ok: true, value: [] }),
}));
vi.mock("@/actions/providers/list-providers", () => ({
  listProviders: (...args: any[]) => mockListProviders(...args),
}));

const mockGetKnowledgebase = vi.fn();
vi.mock("@/actions/knowledgebases/get-knowledgebase", () => ({
  getKnowledgebase: (...args: any[]) => mockGetKnowledgebase(...args),
}));

const mockGetWorkflow = vi.fn();
vi.mock("@/actions/workflows/get-workflow", () => ({
  getWorkflow: (...args: any[]) => mockGetWorkflow(...args),
}));

const mockLoadProjects = vi.fn().mockResolvedValue(true);
const mockLoadAgents = vi.fn().mockResolvedValue(true);
const mockLoadPrompts = vi.fn().mockResolvedValue(true);
const mockLoadSkills = vi.fn().mockResolvedValue(true);
const mockLoadMcpServers = vi.fn().mockResolvedValue(true);
const mockLoadPublicMcpServers = vi.fn().mockResolvedValue(true);
const mockLoadWorkflows = vi.fn().mockResolvedValue(true);

import { DynamicBreadcrumbs } from "@/components/shared/dynamic-breadcrumbs";
import { clearHydrationState } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import { getSkill } from "@/actions/skills/get-skill";
import { listModels } from "@/actions/models/list-models";

describe("DynamicBreadcrumbs", () => {
  it("links the models breadcrumb to the models settings tab", () => {
    mockPathname.mockReturnValue("/settings/models/new");
    render(<DynamicBreadcrumbs />);
    expect(screen.getByRole("link", { name: "Models" })).toHaveAttribute(
      "href", "/settings/providers?tab=models",
    );
  });

  it("decodes built-in agent names and tolerates malformed encoding", () => {
    mockPathname.mockReturnValue("/agents/builtin%3Aresearcher");
    const { rerender } = render(<DynamicBreadcrumbs />);
    expect(screen.getByText("Researcher")).toBeInTheDocument();
    mockPathname.mockReturnValue("/agents/%E0%A4%A");
    expect(() => rerender(<DynamicBreadcrumbs />)).not.toThrow();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    clearHydrationState();
    useAppStore.setState({
      projects: [],
      agents: [],
      prompts: [],
      skills: [
        {
          id: "d6359b3d-89a8-48ce-bcde-6ddced6aa746",
          name: "ai-sdk-nextjs",
          displayName: "AI SDK NextJS",
          description: "Instructions",
          content: "Content",
          files: [],
          enabled: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      mcpServers: [],
      publicMcpServers: [],
      workflows: [],
      chats: {},
      loadProjects: mockLoadProjects,
      loadAgents: mockLoadAgents,
      loadPrompts: mockLoadPrompts,
      loadSkills: mockLoadSkills,
      loadMcpServers: mockLoadMcpServers,
      loadPublicMcpServers: mockLoadPublicMcpServers,
      loadWorkflows: mockLoadWorkflows,
    });
  });

  it("renders skill displayName in breadcrumb for /settings/skills/[id]", () => {
    mockPathname.mockReturnValue(
      "/settings/skills/d6359b3d-89a8-48ce-bcde-6ddced6aa746",
    );

    render(<DynamicBreadcrumbs />);

    expect(screen.getByText("Settings")).toBeDefined();
    expect(screen.getByText("Skills")).toBeDefined();
    expect(screen.getByText("AI SDK NextJS")).toBeDefined();
  });

  it("renders provider name in breadcrumb for /settings/providers/[id]", async () => {
    const providerId = "0bd3d31b-0d47-4811-952c-a8fca8323ca3";
    mockListProviders.mockResolvedValue({
      ok: true,
      value: [{ id: providerId, name: "OpenRouter" }],
    });

    mockPathname.mockReturnValue(`/settings/providers/${providerId}`);

    render(<DynamicBreadcrumbs />);

    expect(await screen.findByText("OpenRouter")).toBeDefined();
  });

  it("still resolves provider name when store hydration re-runs the effect mid-fetch", async () => {
    const providerId = "0bd3d31b-0d47-4811-952c-a8fca8323ca3";
    let resolveProviders: (value: unknown) => void = () => {};
    mockListProviders.mockReturnValue(
      new Promise((resolve) => {
        resolveProviders = resolve;
      }),
    );

    mockPathname.mockReturnValue(`/settings/providers/${providerId}`);

    const { rerender } = render(<DynamicBreadcrumbs />);

    // Simulate a store slice hydrating while the provider fetch is still in
    // flight, which previously cancelled the pending label update.
    useAppStore.setState({ publicMcpServers: [{ id: "srv-1" } as any] });
    rerender(<DynamicBreadcrumbs />);

    resolveProviders({
      ok: true,
      value: [{ id: providerId, name: "OpenRouter" }],
    });

    expect(await screen.findByText("OpenRouter")).toBeDefined();
  });

  it("renders Workflow Builder in breadcrumb for /workflow-builder", () => {
    mockPathname.mockReturnValue("/workflow-builder");

    render(<DynamicBreadcrumbs />);

    expect(screen.getByText("Workflow Builder")).toBeDefined();
  });

  it("does not call getWorkflowRun for project chat route /projects/[id]/[chatId]", async () => {
    const projectId = "11111111-1111-4111-8111-111111111111";
    const chatId = "22222222-2222-4222-8222-222222222222";

    useAppStore.setState({
      projects: [
        {
          id: projectId,
          userId: "user-1",
          name: "My Project",
          description: "",
          globalPrompt: "",
          tools: [],
          knowledgebaseId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      chats: {
        [chatId]: {
          id: chatId,
          title: "Project Chat Session",
          userId: "user-1",
          projectId,
          messages: {},
          currentLeafId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as any,
      },
    });

    mockPathname.mockReturnValue(`/projects/${projectId}/${chatId}`);

    render(<DynamicBreadcrumbs />);

    expect(screen.getByText("Projects")).toBeDefined();
    expect(screen.getByText("My Project")).toBeDefined();
    expect(screen.getByText("Project Chat Session")).toBeDefined();
    expect(mockGetWorkflowRun).not.toHaveBeenCalled();
  });

  it("does not call getWorkflowRun for agent chat route /agents/[id]/[chatId]", async () => {
    const assistantId = "33333333-3333-4333-8333-333333333333";
    const chatId = "44444444-4444-4444-8444-444444444444";

    useAppStore.setState({
      agents: [
        {
          id: assistantId,
          userId: "user-1",
          name: "Coding Assistant",
          description: "",
          prompt: "",
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          promptMode: "all",
          promptIds: [],
          subagentPrompt: "",
          modelId: null,
          knowledgebaseIds: [],
          subagentIds: [],
          guardrails: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      chats: {
        [chatId]: {
          id: chatId,
          title: "Assistant Chat Session",
          userId: "user-1",
          agentId: assistantId,
          assistantId,
          messages: {},
          currentLeafId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as any,
      },
    });

    mockPathname.mockReturnValue(`/agents/${assistantId}/${chatId}`);

    render(<DynamicBreadcrumbs />);

    expect(screen.getByText("Agents")).toBeDefined();
    expect(screen.getByText("Coding Assistant")).toBeDefined();
    expect(screen.getByText("Assistant Chat Session")).toBeDefined();
    expect(mockGetWorkflowRun).not.toHaveBeenCalled();
  });

  it("fetches a 404/null dynamic UUID at most once per pathname across store re-renders", async () => {
    const missingKbId = "55555555-5555-4555-8555-555555555555";
    mockGetKnowledgebase.mockResolvedValue({ ok: false, error: { message: "Not Found" } });
    mockPathname.mockReturnValue(`/knowledgebases/${missingKbId}`);

    const { rerender } = render(<DynamicBreadcrumbs />);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockGetKnowledgebase).toHaveBeenCalledTimes(1);

    // Trigger store re-render with updated projects/agents
    useAppStore.setState({ projects: [{ id: "p-new", name: "New" } as any] });
    rerender(<DynamicBreadcrumbs />);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockGetKnowledgebase).toHaveBeenCalledTimes(1);

    // Navigating away and back resets per-pathname attempted segments
    mockPathname.mockReturnValue("/knowledgebases");
    rerender(<DynamicBreadcrumbs />);
    mockPathname.mockReturnValue(`/knowledgebases/${missingKbId}`);
    rerender(<DynamicBreadcrumbs />);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockGetKnowledgebase).toHaveBeenCalledTimes(2);
  });

  it("hydrates mcpServers on /settings/connectors and never calls loadPublicMcpServers", async () => {
    mockPathname.mockReturnValue("/settings/connectors");

    render(<DynamicBreadcrumbs />);
    await new Promise((r) => setTimeout(r, 20));

    expect(mockLoadMcpServers).toHaveBeenCalledTimes(1);
    expect(mockLoadPublicMcpServers).not.toHaveBeenCalled();
  });

  it("resolves workflow and workflow run labels dynamically and handles thrown errors", async () => {
    const wfId = "66666666-6666-4666-8666-666666666666";
    const runId = "77777777-7777-4777-8777-777777777777";
    mockGetWorkflow.mockResolvedValueOnce({ ok: true, value: { name: "ETL Flow" } });
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: { createdAt: "2026-01-15T10:30:00Z" },
    });
    mockPathname.mockReturnValue(`/workflow-builder/${wfId}/${runId}`);

    render(<DynamicBreadcrumbs />);
    expect(await screen.findByText("ETL Flow")).toBeDefined();
    expect(await screen.findByText(format(new Date("2026-01-15T10:30:00Z"), "dd/MM/yyyy HH:mm"))).toBeInTheDocument();

    // Error branch in dynamic resolver
    const errKbId = "88888888-8888-4888-8888-888888888888";
    mockGetKnowledgebase.mockRejectedValueOnce(new Error("Network down"));
    mockPathname.mockReturnValue(`/knowledgebases/${errKbId}`);
    render(<DynamicBreadcrumbs />);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockGetKnowledgebase).toHaveBeenCalledWith(errKbId);
  });

  it("does not render a breadcrumb at the site root", () => {
    mockPathname.mockReturnValue("/");
    render(<DynamicBreadcrumbs />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it.each(["/", "/workflow-builder/archive/", "/archive/"])(
    "does not look up a UUID outside its supported detail routes (%s)",
    async (prefix) => {
      mockPathname.mockReturnValue(`${prefix}12345678-1234-4234-8234-123456789abc`);
      render(<DynamicBreadcrumbs />);
      await act(async () => {});
      expect(screen.getByText("12345678 1234 4234 8234 123456789abc")).toBeInTheDocument();
      expect(mockGetWorkflow).not.toHaveBeenCalled();
      expect(mockGetWorkflowRun).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["knowledgebases", mockGetKnowledgebase, { name: "Product manual" }, "Product manual"],
    ["settings/skills", getSkill, { name: "review-drafts" }, "review-drafts"],
    ["settings/skills", getSkill, { name: "review-drafts", displayName: "Review drafts" }, "Review drafts"],
    ["settings/models", listModels, [{ label: "Reasoner", modelId: "reasoner" }], "Reasoner"],
    ["settings/models", listModels, [{ label: "", modelId: "reasoner" }], "reasoner"],
  ] as const)("resolves an unloaded label for %s", async (route, action, value, text) => {
    const id = "12345678-1234-4234-8234-123456789abc";
    vi.mocked(action).mockResolvedValueOnce({
      ok: true,
      value: Array.isArray(value) ? value.map((item) => ({ ...item, id })) : { ...value, id },
    });
    mockPathname.mockReturnValue(`/${route}/${id}`);
    render(<DynamicBreadcrumbs />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(action).toHaveBeenCalledOnce();
  });

  it.each([
    ["settings/models", listModels, { ok: true, value: [] }],
    ["settings/models", listModels, { ok: false }],
    ["settings/providers", mockListProviders, { ok: true, value: [] }],
    ["settings/providers", mockListProviders, { ok: false }],
    ["settings/skills", getSkill, { ok: false }],
    ["workflow-builder", mockGetWorkflow, { ok: false }],
    ["workflow-builder/66666666-6666-4666-8666-666666666666", mockGetWorkflowRun, { ok: true, value: null }],
  ] as const)("keeps a readable fallback when %s does not resolve", async (route, action, response) => {
    const id = "12345678-1234-4234-8234-123456789abc";
    if (action === mockGetWorkflowRun) mockGetWorkflow.mockResolvedValueOnce({ ok: false });
    vi.mocked(action).mockResolvedValueOnce(response);
    mockPathname.mockReturnValue(`/${route}/${id}`);
    render(<DynamicBreadcrumbs />);
    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    expect(screen.getByText("12345678 1234 4234 8234 123456789abc")).toBeInTheDocument();
  });

  it.each([
    ["settings/prompts", "prompts", { title: "Summarize" }, "Summarize"],
    ["settings/connectors", "mcpServers", { name: "Calendar" }, "Calendar"],
    ["settings/skills", "skills", { name: "validate-input" }, "validate-input"],
    ["workflow-builder", "workflows", { name: "Billing workflow" }, "Billing workflow"],
  ] as const)("prefers the hydrated %s label", (route, storeKey, record, label) => {
    const id = "12345678-1234-4234-8234-123456789abc";
    useAppStore.setState({ [storeKey]: [{ id, ...record }] });
    mockPathname.mockReturnValue(`/${route}/${id}`);
    render(<DynamicBreadcrumbs />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("uses the stored title for standalone chats", () => {
    const id = "12345678-1234-4234-8234-123456789abc";
    useAppStore.setState({ chats: {
      [id]: { id, title: "A conversation", userId: "user", currentLeafId: null, messages: {}, createdAt: new Date(), updatedAt: new Date() },
    } });
    mockPathname.mockReturnValue(`/chats/${id}`);
    render(<DynamicBreadcrumbs />);
    expect(screen.getByText("A conversation")).toBeInTheDocument();
  });

  it("reuses a pending lookup across navigation and does not re-fetch a resolved label", async () => {
    const id = "12345678-1234-4234-8234-123456789abc";
    const pending = Promise.withResolvers<unknown>();
    mockGetKnowledgebase.mockReturnValueOnce(pending.promise);
    mockPathname.mockReturnValue(`/knowledgebases/${id}`);
    const { rerender, unmount } = render(<DynamicBreadcrumbs />);
    mockPathname.mockReturnValue("/knowledgebases");
    rerender(<DynamicBreadcrumbs />);
    mockPathname.mockReturnValue(`/knowledgebases/${id}`);
    rerender(<DynamicBreadcrumbs />);
    expect(mockGetKnowledgebase).toHaveBeenCalledOnce();
    await act(async () => pending.resolve({ ok: true, value: { name: "Resolved base" } }));
    expect(screen.getByText("Resolved base")).toBeInTheDocument();
    mockPathname.mockReturnValue(`/knowledgebases/${id}/documents`);
    rerender(<DynamicBreadcrumbs />);
    expect(mockGetKnowledgebase).toHaveBeenCalledOnce();
    unmount();
  });
});
