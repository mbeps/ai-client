import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRedirect = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
);
const mockReplace = vi.hoisted(() => vi.fn());
const mockGetWorkflowRun = vi.hoisted(() => vi.fn());
const mockListWorkflows = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
  useRouter: () => ({ replace: mockReplace }),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
  }: {
    children: React.ReactNode;
    href: string;
  }) => <a href={href}>{children}</a>,
}));
vi.mock("@/actions/workflow-runs/get-workflow-run", () => ({
  getWorkflowRun: mockGetWorkflowRun,
}));
vi.mock("@/actions/workflows/list-workflows", () => ({
  listWorkflows: mockListWorkflows,
}));
vi.mock("@/components/workflows/editor/workflow-card", () => ({
  WorkflowCard: ({ workflow }: { workflow: { name: string } }) => (
    <div data-testid="workflow-card">{workflow.name}</div>
  ),
}));

import WorkflowsPage from "@/app/(main)/workflow-builder/page";

describe("WorkflowsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to run detail route when ?runId= resolves to a workflow run", async () => {
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: { id: "run-99", workflowId: "wf-42" },
    });

    await expect(
      WorkflowsPage({ searchParams: Promise.resolve({ runId: "run-99" }) }),
    ).rejects.toThrow("NEXT_REDIRECT:/workflow-builder/wf-42/run-99");
    expect(mockRedirect).toHaveBeenCalledWith("/workflow-builder/wf-42/run-99");
  });

  it("renders distinct error state instead of empty state when listWorkflows fails", async () => {
    mockListWorkflows.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Database offline" },
    });

    const element = await WorkflowsPage({});
    render(element);

    expect(screen.getByText("Failed to load workflows")).toBeInTheDocument();
    expect(screen.getByText("Database offline")).toBeInTheDocument();
    expect(screen.queryByText("No workflows found")).not.toBeInTheDocument();
  });

  it("filters workflows by trimmed case-insensitive name query and preserves scope in URL (C7-03)", async () => {
    mockListWorkflows.mockResolvedValueOnce({
      ok: true,
      value: [
        { id: "wf-1", name: "Invoice Sync" },
        { id: "wf-2", name: "Daily Digest" },
      ],
    });

    const element = await WorkflowsPage({
      searchParams: Promise.resolve({ scope: "mine", q: "  invoice  " }),
    });
    render(element);

    expect(screen.getAllByTestId("workflow-card")).toHaveLength(1);
    expect(screen.getByText("Invoice Sync")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: /search workflows/i }), {
      target: { value: "digest" },
    });
    expect(mockReplace).toHaveBeenCalledWith(
      "/workflow-builder?scope=mine&q=digest",
    );
  });

  it("renders shared-specific empty state without Create Workflow CTA when scope=shared (C12-01)", async () => {
    mockListWorkflows.mockResolvedValueOnce({
      ok: true,
      value: [{ id: "wf-1", name: "Owned Only" }],
    });

    const element = await WorkflowsPage({
      searchParams: Promise.resolve({ scope: "shared" }),
    });
    render(element);

    expect(
      screen.getByText("No workflows have been shared with you yet."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /create workflow/i }),
    ).not.toBeInTheDocument();
  });

  it("renders search no-match state when query matches nothing", async () => {
    mockListWorkflows.mockResolvedValueOnce({
      ok: true,
      value: [{ id: "wf-1", name: "Invoice Sync" }],
    });

    const element = await WorkflowsPage({
      searchParams: Promise.resolve({ q: "nope" }),
    });
    render(element);

    expect(
      screen.getByText("No workflows match your search"),
    ).toBeInTheDocument();
  });

  it("matches workflow description during case-insensitive search (WF1-03)", async () => {
    mockListWorkflows.mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "wf-1",
          name: "Invoice Sync",
          description: "Nightly billing export",
        },
        {
          id: "wf-2",
          name: "Daily Digest",
          description: null,
        },
      ],
    });

    const element = await WorkflowsPage({
      searchParams: Promise.resolve({ q: "BILLING" }),
    });
    render(element);

    expect(screen.getAllByTestId("workflow-card")).toHaveLength(1);
    expect(screen.getByText("Invoice Sync")).toBeInTheDocument();
  });

  it("preserves newly clicked scope when searching immediately before RSC prop refresh (WF1-04)", async () => {
    mockListWorkflows.mockResolvedValueOnce({
      ok: true,
      value: [{ id: "wf-1", name: "Invoice Sync" }],
    });

    const element = await WorkflowsPage({
      searchParams: Promise.resolve({ scope: "all" }),
    });
    render(element);

    fireEvent.mouseDown(screen.getByRole("tab", { name: /^mine$/i }), {
      button: 0,
    });
    expect(mockReplace).toHaveBeenLastCalledWith(
      "/workflow-builder?scope=mine",
    );

    fireEvent.change(screen.getByRole("searchbox", { name: /search workflows/i }), {
      target: { value: "invoice" },
    });
    expect(mockReplace).toHaveBeenLastCalledWith(
      "/workflow-builder?scope=mine&q=invoice",
    );
  });

  it("resets local scope and search state when RSC props change", async () => {
    mockListWorkflows.mockResolvedValueOnce({
      ok: true,
      value: [{ id: "wf-1", name: "Invoice Sync" }],
    });

    const element = await WorkflowsPage({
      searchParams: Promise.resolve({ scope: "all", q: "inv" }),
    });
    const { rerender } = render(element);

    mockListWorkflows.mockResolvedValueOnce({
      ok: true,
      value: [{ id: "wf-1", name: "Invoice Sync" }],
    });
    const updated = await WorkflowsPage({
      searchParams: Promise.resolve({ scope: "shared", q: "sync" }),
    });
    rerender(updated);

    expect(
      screen.getByRole("searchbox", { name: /search workflows/i }),
    ).toHaveValue("sync");
    expect(
      screen.getByRole("tab", { name: /shared with me/i }),
    ).toHaveAttribute("aria-selected", "true");
  });
});
