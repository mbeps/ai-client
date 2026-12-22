import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { DashboardView } from "@/components/settings/dashboard-view";
import type { DashboardStats } from "@/types/settings/dashboard-stats";

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => (
    <div data-testid="responsive-container">{children}</div>
  ),
  BarChart: ({ children }: { children: ReactNode }) => (
    <div data-testid="bar-chart">{children}</div>
  ),
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Bar: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

function makeStats(overrides: Partial<DashboardStats> = {}): DashboardStats {
  return {
    workspace: {
      chats: 12,
      messages: 145,
      projects: 3,
      agents: 4,
      knowledgebases: 2,
      workflows: 5,
    },
    config: {
      providers: { total: 3, enabled: 2 },
      models: { total: 10, enabled: 7 },
      prompts: 8,
      skills: { total: 6, enabled: 5 },
      memories: 14,
      connectors: { total: 6, enabled: 4 },
    },
    attachments: { count: 9, bytes: 1024 },
    kbDocuments: {
      total: 6,
      bytes: 2048,
      chunks: 120,
      tokens: 15000,
      byStatus: { pending: 1, processing: 2, ready: 3, failed: 0 },
    },
    workflowRuns: {
      pending: 0,
      running: 1,
      awaiting_review: 2,
      awaiting_tool_approval: 0,
      completed: 7,
      failed: 1,
    },
    workflowTranslations: {
      pending: 0,
      translating: 1,
      completed: 4,
      failed: 0,
    },
    chatActivity30d: [
      { date: "2026-12-21", count: 2 },
      { date: "2026-12-22", count: 5 },
    ],
    ...overrides,
  };
}

describe("DashboardView", () => {
  it("renders KPI cards, formatted storage, ratios, and chart when activity exists", () => {
    render(<DashboardView stats={makeStats()} />);

    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("145")).toBeInTheDocument();
    expect(screen.getByText("3.0 KB")).toBeInTheDocument();
    expect(screen.getByText("120")).toBeInTheDocument();
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getByText("7 / 10")).toBeInTheDocument();
    expect(screen.getByText("5 / 6")).toBeInTheDocument();
    expect(screen.getByText("4 / 6")).toBeInTheDocument();
    expect(screen.getByText("11 runs")).toBeInTheDocument();
    expect(screen.getByText("5 translations")).toBeInTheDocument();
    expect(screen.getByTestId("bar-chart")).toBeInTheDocument();
  });

  it("renders empty-state message and 0 B when user has no data", () => {
    const emptyStats = makeStats({
      workspace: {
        chats: 0,
        messages: 0,
        projects: 0,
        agents: 0,
        knowledgebases: 0,
        workflows: 0,
      },
      attachments: { count: 0, bytes: 0 },
      kbDocuments: {
        total: 0,
        bytes: 0,
        chunks: 0,
        tokens: 0,
        byStatus: { pending: 0, processing: 0, ready: 0, failed: 0 },
      },
      workflowRuns: {
        pending: 0,
        running: 0,
        awaiting_review: 0,
        awaiting_tool_approval: 0,
        completed: 0,
        failed: 0,
      },
      workflowTranslations: {
        pending: 0,
        translating: 0,
        completed: 0,
        failed: 0,
      },
      chatActivity30d: [
        { date: "2026-12-21", count: 0 },
        { date: "2026-12-22", count: 0 },
      ],
    });

    render(<DashboardView stats={emptyStats} />);

    expect(screen.getByText("0 B")).toBeInTheDocument();
    expect(
      screen.getByText("No chat activity in the last 30 days."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("bar-chart")).not.toBeInTheDocument();
  });
});
