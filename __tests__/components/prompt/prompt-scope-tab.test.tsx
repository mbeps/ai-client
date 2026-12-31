import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/shared/scope-configurator", () => ({
  ScopeConfigurator: ({
    projectIds,
    onProjectIdsChange,
    agentIds,
    onAgentIdsChange,
  }: {
    projectIds: string[];
    onProjectIdsChange: (ids: string[]) => void;
    agentIds: string[];
    onAgentIdsChange: (ids: string[]) => void;
  }) => (
    <div>
      <span data-testid="project-ids">{JSON.stringify(projectIds)}</span>
      <span data-testid="agent-ids">{JSON.stringify(agentIds)}</span>
      <button type="button" onClick={() => onProjectIdsChange(["p1"])}>
        Set Projects
      </button>
      <button type="button" onClick={() => onAgentIdsChange(["a1"])}>
        Set Agents
      </button>
    </div>
  ),
}));

import { PromptScopeTab } from "@/components/prompt/prompt-scope-tab";

describe("PromptScopeTab", () => {
  it("defaults undefined projectIds/agentIds to [] and updates form on change", () => {
    const setValue = vi.fn();
    const form = {
      watch: vi.fn().mockReturnValue(undefined),
      setValue,
      formState: { isDirty: false },
    } as any;

    render(<PromptScopeTab form={form} isSubmitting={false} />);

    expect(screen.getByTestId("project-ids").textContent).toBe("[]");
    expect(screen.getByTestId("agent-ids").textContent).toBe("[]");

    fireEvent.click(screen.getByText("Set Projects"));
    expect(setValue).toHaveBeenCalledWith("projectIds", ["p1"], {
      shouldDirty: true,
    });

    fireEvent.click(screen.getByText("Set Agents"));
    expect(setValue).toHaveBeenCalledWith("agentIds", ["a1"], {
      shouldDirty: true,
    });
  });

  it("passes existing projectIds and agentIds when defined", () => {
    const form = {
      watch: vi.fn((field: string) =>
        field === "projectIds" ? ["p2"] : ["a2"],
      ),
      setValue: vi.fn(),
    } as any;

    render(<PromptScopeTab form={form} isSubmitting={true} />);

    expect(screen.getByTestId("project-ids").textContent).toBe('["p2"]');
    expect(screen.getByTestId("agent-ids").textContent).toBe('["a2"]');
  });
});
