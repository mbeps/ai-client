import { describe, expect, it } from "vitest";
import { formatEntityScopeLabel } from "@/components/shared/format-entity-scope-label";

const projects = [{ id: "p1", name: "Alpha" }];
const agents = [{ id: "a1", name: "Helper" }];

describe("formatEntityScopeLabel", () => {
  it("returns Global when unscoped or ids are undefined", () => {
    expect(formatEntityScopeLabel({}, projects, agents)).toBe("Global");
    expect(
      formatEntityScopeLabel({ projectIds: [], agentIds: [] }, projects, agents),
    ).toBe("Global");
  });

  it("names a single project, falling back to a generic label", () => {
    expect(
      formatEntityScopeLabel({ projectIds: ["p1"] }, projects, agents),
    ).toBe("Project: Alpha");
    expect(
      formatEntityScopeLabel({ projectIds: ["gone"] }, projects, agents),
    ).toBe("Project: Project");
  });

  it("counts multiple projects", () => {
    expect(
      formatEntityScopeLabel({ projectIds: ["p1", "p2"] }, projects, agents),
    ).toBe("2 Projects");
  });

  it("names a single agent, falling back to a generic label", () => {
    expect(formatEntityScopeLabel({ agentIds: ["a1"] }, projects, agents)).toBe(
      "Agent: Helper",
    );
    expect(
      formatEntityScopeLabel({ agentIds: ["gone"] }, projects, agents),
    ).toBe("Agent: Agent");
  });

  it("counts multiple agents", () => {
    expect(
      formatEntityScopeLabel({ agentIds: ["a1", "a2"] }, projects, agents),
    ).toBe("2 Agents");
  });

  it("summarises mixed project and agent scope", () => {
    expect(
      formatEntityScopeLabel(
        { projectIds: ["p1"], agentIds: ["a1"] },
        projects,
        agents,
      ),
    ).toBe("1 Proj, 1 Agent");
  });
});
