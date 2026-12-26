import { render, screen } from "@testing-library/react";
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
const mockListModels = vi.fn().mockResolvedValue({ ok: true, value: [] });
vi.mock("@/actions/models/list-models", () => ({
  listModels: (...args: any[]) => mockListModels(...args),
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
const mockLoadKnowledgebases = vi.fn().mockResolvedValue(true);
const mockLoadMcpServers = vi.fn().mockResolvedValue(true);
const mockLoadPublicMcpServers = vi.fn().mockResolvedValue(true);
const mockLoadWorkflows = vi.fn().mockResolvedValue(true);

import { DynamicBreadcrumbs } from "@/components/shared/dynamic-breadcrumbs";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import { providerRegistryCacheStore } from "@/lib/providers/registry-cache-store";
import {
  clearHydrationState,
  inFlightHydrations,
} from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";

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
    invalidateProviderRegistryCache(undefined, { silent: true });
    mockLoadKnowledgebases.mockResolvedValue(true);
    mockListModels.mockResolvedValue({ ok: true, value: [] });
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
      knowledgebases: [],
      mcpServers: [],
      publicMcpServers: [],
      workflows: [],
      chats: {},
      loadProjects: mockLoadProjects,
      loadAgents: mockLoadAgents,
      loadPrompts: mockLoadPrompts,
      loadSkills: mockLoadSkills,
      loadKnowledgebases: mockLoadKnowledgebases,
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

    // Error branch in dynamic resolver
    const errKbId = "88888888-8888-4888-8888-888888888888";
    mockGetKnowledgebase.mockRejectedValueOnce(new Error("Network down"));
    mockPathname.mockReturnValue(`/knowledgebases/${errKbId}`);
    render(<DynamicBreadcrumbs />);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockGetKnowledgebase).toHaveBeenCalledWith(errKbId);
  });

  it("reuses providerRegistryCacheStore for provider and model labels without redundant RPCs", async () => {
    const providerId = "0bd3d31b-0d47-4811-952c-a8fca8323ca3";
    const modelId = "1bd3d31b-0d47-4811-952c-a8fca8323ca4";
    const now = Date.now();
    providerRegistryCacheStore.cache.providers.data = [
      { id: providerId, name: "Cached OpenRouter" },
    ];
    providerRegistryCacheStore.cache.providers.fetchedAt = now;
    providerRegistryCacheStore.cache.providers.updatedAt = now;
    providerRegistryCacheStore.cache.models.data = [
      { id: modelId, label: "Cached Claude", modelId: "claude-4" },
    ];
    providerRegistryCacheStore.cache.models.fetchedAt = now;
    providerRegistryCacheStore.cache.models.updatedAt = now;

    mockPathname.mockReturnValue(`/settings/providers/${providerId}`);
    const { rerender } = render(<DynamicBreadcrumbs />);
    expect(await screen.findByText("Cached OpenRouter")).toBeDefined();
    expect(mockListProviders).not.toHaveBeenCalled();

    mockPathname.mockReturnValue(`/settings/models/${modelId}`);
    rerender(<DynamicBreadcrumbs />);
    expect(await screen.findByText("Cached Claude")).toBeDefined();
    expect(mockListModels).not.toHaveBeenCalled();
  });

  it("skips fallback single-entity KB fetch while knowledgebases hydration is in flight", async () => {
    const kbId = "99999999-9999-4999-8999-999999999999";
    let resolveLoad!: (ok: boolean) => void;
    mockLoadKnowledgebases.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    mockPathname.mockReturnValue(`/knowledgebases/${kbId}`);
    render(<DynamicBreadcrumbs />);

    expect(inFlightHydrations.has("knowledgebases")).toBe(true);
    expect(mockGetKnowledgebase).not.toHaveBeenCalled();

    useAppStore.setState({
      knowledgebases: [
        {
          id: kbId,
          userId: "u1",
          name: "Hydrated KB",
          description: null,
          metadataModelId: null,
          indexStatus: "ready",
          lastIndexedAt: null,
          documentCount: 0,
          storageBytes: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });
    resolveLoad(true);

    expect(await screen.findByText("Hydrated KB")).toBeDefined();
    expect(mockGetKnowledgebase).not.toHaveBeenCalled();
  });

  it("populates cache on uncached model fetch and handles ok:false for providers and models without caching errors", async () => {
    const modelId = "2bd3d31b-0d47-4811-952c-a8fca8323ca5";
    const missingProviderId = "3bd3d31b-0d47-4811-952c-a8fca8323ca6";

    // Uncached model fetch success (label empty -> falls back to modelId)
    mockListModels.mockResolvedValueOnce({
      ok: true,
      value: [{ id: modelId, label: "", modelId: "gpt-fallback" }],
    });
    mockPathname.mockReturnValue(`/settings/models/${modelId}`);
    const { rerender } = render(<DynamicBreadcrumbs />);
    expect(await screen.findByText("gpt-fallback")).toBeDefined();
    expect(mockListModels).toHaveBeenCalledTimes(1);

    // Uncached provider ok: false -> logs error, does not cache
    mockListProviders.mockResolvedValueOnce({
      ok: false,
      error: { message: "Provider list failed" },
    });
    mockPathname.mockReturnValue(`/settings/providers/${missingProviderId}`);
    rerender(<DynamicBreadcrumbs />);
    await new Promise((r) => setTimeout(r, 20));
    expect(providerRegistryCacheStore.cache.providers.data).toBeNull();
  });
});
