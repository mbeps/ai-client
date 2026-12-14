import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import type { Agent } from "@/types/agent/agent";

const { mockUpdateAgent, mockToastError, mockToastSuccess } = vi.hoisted(
  () => ({
    mockUpdateAgent: vi.fn(),
    mockToastError: vi.fn(),
    mockToastSuccess: vi.fn(),
  }),
);

vi.mock("@/actions/agents/update-agent", () => ({
  updateAgent: (...args: unknown[]) => mockUpdateAgent(...args),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
  },
}));

import { useAgentEditor } from "@/components/agent/use-agent-editor";
import { useAppStore } from "@/lib/store/use-app-store";

const BASE_AGENT: Agent = {
  id: "agent-1",
  userId: "user-1",
  name: "Agent One",
  description: "Desc",
  prompt: "Prompt",
  subagentPrompt: "Sub",
  modelId: "gpt-4o",
  reasoningEffort: "medium",
  knowledgebaseIds: ["kb-1"],
  tools: ["tool-1"],
  skillMode: "dynamic",
  skillIds: ["sk-1"],
  promptMode: "all",
  promptIds: ["p-1"],
  subagentIds: ["sub-1"],
  guardrails: DEFAULT_AGENT_GUARDRAILS,
  isBuiltIn: false,
  isOrchestrator: false,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
};

describe("useAgentEditor", () => {
  const mockLoadAgents = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ loadAgents: mockLoadAgents });
  });

  it("preserves mid-save edits when loadAgents refreshes the store", async () => {
    let resolveUpdate!: (val: { ok: true; value: Agent }) => void;
    mockUpdateAgent.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    const { result, rerender } = renderHook(
      ({ agent }) => useAgentEditor("agent-1", agent),
      { initialProps: { agent: BASE_AGENT } },
    );

    act(() => {
      result.current.setForm((prev) => ({ ...prev, name: "  First Edit  " }));
    });

    let savePromise!: Promise<void>;
    act(() => {
      savePromise = result.current.handleSaveDetails() as Promise<void>;
    });

    // User types another edit while updateAgent is still in-flight
    act(() => {
      result.current.setForm((prev) => ({
        ...prev,
        name: "Mid-Save Edit",
      }));
    });

    await act(async () => {
      resolveUpdate({ ok: true, value: BASE_AGENT });
      await savePromise;
    });

    // Store refresh arrives with server's older "First Edit"
    rerender({ agent: { ...BASE_AGENT, name: "First Edit" } });

    expect(result.current.form.name).toBe("Mid-Save Edit");
    expect(mockToastSuccess).toHaveBeenCalledWith("Agent details saved");
  });

  it("handles error results and thrown errors on save", async () => {
    mockUpdateAgent.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Save failed" },
    });

    const { result } = renderHook(() => useAgentEditor("agent-1", BASE_AGENT));

    await act(async () => {
      await result.current.handleSaveDetails();
    });
    expect(mockToastError).toHaveBeenCalledWith("Save failed");

    mockUpdateAgent.mockRejectedValueOnce(new Error("Network"));
    await act(async () => {
      await result.current.handleSaveTools();
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to update agent");
  });

  it("resyncs form when switching agent IDs and saves all sections", async () => {
    mockUpdateAgent.mockResolvedValue({ ok: true, value: BASE_AGENT });

    const { result, rerender } = renderHook(
      ({ agent }) => useAgentEditor(agent.id, agent),
      { initialProps: { agent: BASE_AGENT } },
    );

    await act(async () => {
      await result.current.handleSavePrompts();
      await result.current.handleSaveKbs();
      await result.current.handleSaveSkills();
      await result.current.handleSaveSubagents();
      await result.current.handleSaveGuardrails();
    });

    expect(mockUpdateAgent).toHaveBeenCalledTimes(5);

    const otherAgent: Agent = { ...BASE_AGENT, id: "agent-2", name: "Agent Two" };
    rerender({ agent: otherAgent });

    await waitFor(() => {
      expect(result.current.form.name).toBe("Agent Two");
    });
  });
});
