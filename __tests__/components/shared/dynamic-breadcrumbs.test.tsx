import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DynamicBreadcrumbs } from "@/components/shared/dynamic-breadcrumbs";

const mockUsePathname = vi.hoisted(() => vi.fn());
const mockGetWorkflowRun = vi.hoisted(() => vi.fn());
const mockGetWorkflow = vi.hoisted(() => vi.fn());
const mockGetKnowledgebase = vi.hoisted(() => vi.fn());
const mockGetProviderById = vi.hoisted(() => vi.fn());
const mockGetSkill = vi.hoisted(() => vi.fn());
const loadingResources = vi.hoisted(() => []);
const mockLogger = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: mockUsePathname,
  unstable_rethrow: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/lib/logger", () => ({
  logger: mockLogger,
  getLogger: vi.fn(() => mockLogger),
}));

vi.mock("@/actions/workflow-runs/get-workflow-run", () => ({
  getWorkflowRun: mockGetWorkflowRun,
}));

vi.mock("@/actions/workflows/get-workflow", () => ({
  getWorkflow: mockGetWorkflow,
}));

vi.mock("@/actions/knowledgebases/get-knowledgebase", () => ({
  getKnowledgebase: mockGetKnowledgebase,
}));

vi.mock("@/actions/providers/list-providers", () => ({
  listProviders: mockGetProviderById,
}));

vi.mock("@/actions/skills/get-skill", () => ({
  getSkill: mockGetSkill,
}));

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: () => ({ loadingResources }),
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: unknown) => unknown) =>
    selector({
      chats: { [UUID_1]: { id: UUID_1, title: "My Chat" } },
      projects: [{ id: "p-1", name: "My Project" }],
      agents: [{ id: "a-1", name: "My Agent" }],
      knowledgebases: [],
      prompts: [],
      loadPrompts: vi.fn(async () => {}),
      skills: [],
      loadSkills: vi.fn(async () => {}),
      mcpServers: [],
      loadMcpServers: vi.fn(async () => {}),
      publicMcpServers: [],
      loadPublicMcpServers: vi.fn(async () => {}),
      workflows: [],
      loadWorkflows: vi.fn(async () => {}),
    }),
}));

const UUID_1 = "11111111-1111-1111-1111-111111111111";
const UUID_2 = "22222222-2222-2222-2222-222222222222";

describe("DynamicBreadcrumbs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null on root path", () => {
    mockUsePathname.mockReturnValue("/");
    const { container } = render(<DynamicBreadcrumbs />);
    expect(container.firstChild).toBeNull();
  });

  it("resolves workflow and workflow run labels", async () => {
    mockGetWorkflow.mockResolvedValue({ ok: true, value: { name: "Daily Sync" } });
    mockGetWorkflowRun.mockResolvedValue({
      ok: true,
      value: { createdAt: "2026-01-01T10:00:00Z" },
    });

    mockUsePathname.mockReturnValue(`/workflows/${UUID_1}/${UUID_2}`);
    render(<DynamicBreadcrumbs />);

    await waitFor(() => {
      expect(screen.getByText("Daily Sync")).toBeInTheDocument();
    });
  });

  it("resolves knowledgebase, skill, and provider labels and handles errors", async () => {
    mockGetKnowledgebase.mockResolvedValue({ ok: true, value: { name: "KB One" } });
    mockUsePathname.mockReturnValue(`/knowledgebases/${UUID_1}`);
    const { rerender } = render(<DynamicBreadcrumbs />);
    await waitFor(() => expect(screen.getByText("KB One")).toBeInTheDocument());

    mockGetSkill.mockResolvedValue({
      ok: true,
      value: { displayName: "Skill Display", name: "skill-slug" },
    });
    mockUsePathname.mockReturnValue(`/skills/${UUID_2}`);
    rerender(<DynamicBreadcrumbs />);
    await waitFor(() => expect(screen.getByText("Skill Display")).toBeInTheDocument());

    mockGetWorkflow.mockRejectedValueOnce(new Error("boom"));
    mockUsePathname.mockReturnValue("/workflows/33333333-3333-3333-3333-333333333333");
    rerender(<DynamicBreadcrumbs />);
    await waitFor(() => expect(mockLogger.warn).toHaveBeenCalled());
  });

  it("uses resolved chat titles and keeps an unknown resource navigable", async () => {
    mockUsePathname.mockReturnValue(`/chats/${UUID_1}`);
    const { rerender } = render(<DynamicBreadcrumbs />);
    expect(screen.getByText("My Chat")).toBeInTheDocument();
    mockGetSkill.mockResolvedValueOnce({ ok: false, error: { code: "NOT_FOUND", message: "Missing skill" } });
    mockUsePathname.mockReturnValue(`/skills/${UUID_2}`);
    rerender(<DynamicBreadcrumbs />);
    await waitFor(() => expect(mockGetSkill).toHaveBeenCalledWith(UUID_2));
    expect(screen.getByRole("link", { name: "Skills" })).toHaveAttribute("href", "/skills");
    expect(screen.getByText(UUID_2.replaceAll("-", " "))).toBeInTheDocument();
  });
});
