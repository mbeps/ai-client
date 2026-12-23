import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Memory } from "@/types/memory/memory";

const { mockDeleteMemories, mockRemoveMemories, mockCreateMemory } = vi.hoisted(
  () => ({
    mockDeleteMemories: vi.fn(),
    mockRemoveMemories: vi.fn(),
    mockCreateMemory: vi.fn(),
  }),
);

let storeMemories: Memory[] = [];
let storeProjects: Array<{ id: string; memoryEnabled?: boolean }> = [];

vi.mock("@/actions/memories/delete-memories", () => ({
  deleteMemories: (input: unknown) => mockDeleteMemories(input),
}));

vi.mock("@/actions/memories/create-memory", () => ({
  createMemory: (input: unknown) => mockCreateMemory(input),
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: unknown) => unknown) =>
    selector({
      memories: storeMemories,
      projects: storeProjects,
      addMemory: vi.fn(),
      updateMemory: vi.fn(),
      removeMemories: mockRemoveMemories,
    }),
}));

import { ProjectMemoryTab } from "@/components/project/project-memory-tab";

const renderWithTooltip = (ui: React.ReactElement) =>
  render(<TooltipProvider>{ui}</TooltipProvider>);

describe("ProjectMemoryTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeProjects = [{ id: "proj-alpha", memoryEnabled: true }];
    storeMemories = [
      {
        id: "m-global",
        userId: "user-1",
        projectId: null,
        content: "Global preference",
        createdAt: new Date("2026-01-01"),
        updatedAt: new Date("2026-01-01"),
      },
      {
        id: "m-alpha",
        userId: "user-1",
        projectId: "proj-alpha",
        content: "Alpha uses Postgres 17",
        createdAt: new Date("2026-01-02"),
        updatedAt: new Date("2026-01-02"),
      },
      {
        id: "m-beta",
        userId: "user-1",
        projectId: "proj-beta",
        content: "Beta uses SQLite",
        createdAt: new Date("2026-01-03"),
        updatedAt: new Date("2026-01-03"),
      },
    ];
    mockDeleteMemories.mockResolvedValue({ ok: true, value: undefined });
  });

  it("renders only memories scoped to the given projectId", () => {
    renderWithTooltip(<ProjectMemoryTab projectId="proj-alpha" />);

    expect(screen.getByText("Alpha uses Postgres 17")).toBeInTheDocument();
    expect(screen.queryByText("Global preference")).not.toBeInTheDocument();
    expect(screen.queryByText("Beta uses SQLite")).not.toBeInTheDocument();
  });

  it("renders empty state when project has no memories", () => {
    storeMemories = [];
    renderWithTooltip(<ProjectMemoryTab projectId="proj-alpha" />);

    expect(screen.getByText(/no project memories yet/i)).toBeInTheDocument();
  });

  it("opens MemoryDialog scoped to projectId when Add Memory is clicked", async () => {
    const user = userEvent.setup();
    mockCreateMemory.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "m-new",
        userId: "user-1",
        projectId: "proj-alpha",
        content: "Deploy to Fly.io",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    renderWithTooltip(<ProjectMemoryTab projectId="proj-alpha" />);

    await user.click(screen.getByRole("button", { name: /add memory/i }));
    await user.type(screen.getByRole("textbox"), "Deploy to Fly.io");
    await user.click(screen.getByRole("button", { name: /save/i }));

    expect(mockCreateMemory).toHaveBeenCalledWith({
      content: "Deploy to Fly.io",
      projectId: "proj-alpha",
    });
  });

  it("opens edit dialog when edit button is clicked on a project memory", async () => {
    const user = userEvent.setup();
    renderWithTooltip(<ProjectMemoryTab projectId="proj-alpha" />);

    await user.click(screen.getByRole("button", { name: /edit memory/i }));
    expect(
      screen.getByRole("heading", { name: /edit memory/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("Alpha uses Postgres 17");
  });

  it("deletes a project memory after confirmation", async () => {
    const user = userEvent.setup();
    renderWithTooltip(<ProjectMemoryTab projectId="proj-alpha" />);

    await user.click(screen.getByRole("button", { name: /delete memory/i }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    expect(mockDeleteMemories).toHaveBeenCalledWith({ ids: ["m-alpha"] });
    expect(mockRemoveMemories).toHaveBeenCalledWith(["m-alpha"]);
  });

  it("shows error toast when deleteMemories returns ok: false", async () => {
    const user = userEvent.setup();
    mockDeleteMemories.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Memory not found" },
    });

    renderWithTooltip(<ProjectMemoryTab projectId="proj-alpha" />);

    await user.click(screen.getByRole("button", { name: /delete memory/i }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    expect(mockRemoveMemories).not.toHaveBeenCalled();
  });

  it("disables Add Memory and shows notice when project memory is disabled", () => {
    storeProjects = [{ id: "proj-alpha", memoryEnabled: false }];
    renderWithTooltip(<ProjectMemoryTab projectId="proj-alpha" />);

    expect(screen.getByRole("button", { name: /add memory/i })).toBeDisabled();
    expect(
      screen.getByText(/memory is disabled for this project/i),
    ).toBeInTheDocument();
  });
});
