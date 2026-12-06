import { describe, expect, it } from "vitest";
import {
  filterSkillRowsForScope,
  resolveContextSkills,
  resolveSkillPromptSections,
} from "@/lib/skills/resolve-context-skills";
import type { SkillRow } from "@/types/skill/skill-row";

const skillOne = {
  id: "sk-1",
  name: "skill-one",
  displayName: "Skill One",
  description: "First",
  content: "One body",
} as SkillRow;

const skillTwo = {
  id: "sk-2",
  name: "skill-two",
  displayName: "Skill Two",
  description: "Second",
  content: "Two body",
} as SkillRow;

const skillThree = {
  id: "sk-3",
  name: "skill-three",
  displayName: "Skill Three",
  description: "Third",
  content: "Three body",
} as SkillRow;

const allSkills = [skillOne, skillTwo, skillThree];

describe("resolveContextSkills", () => {
  describe("mode none", () => {
    it("returns empty catalog and no preloaded skills, ignoring entity ids", () => {
      const result = resolveContextSkills({
        skillMode: "none",
        skillIds: ["sk-1", "sk-2"],
        userSkills: allSkills,
      });

      expect(result.availableSkills).toEqual([]);
      expect(result.selectedSkills).toEqual([]);
    });

    it("returns empty results when there are no user skills at all", () => {
      const result = resolveContextSkills({
        skillMode: "none",
        skillIds: [],
        userSkills: [],
      });

      expect(result).toEqual({ availableSkills: [], selectedSkills: [] });
    });
  });

  describe("mode specific", () => {
    it("preloads configured skills and offers the rest through the catalog", () => {
      const result = resolveContextSkills({
        skillMode: "specific",
        skillIds: ["sk-1"],
        userSkills: allSkills,
      });

      expect(result.selectedSkills).toEqual([skillOne]);
      expect(result.availableSkills.map((s) => s.name)).toEqual([
        "skill-two",
        "skill-three",
      ]);
    });

    it("matches a preloaded skill by name when given the skill name", () => {
      const result = resolveContextSkills({
        skillMode: "specific",
        skillIds: ["skill-two"],
        userSkills: allSkills,
      });

      expect(result.selectedSkills).toEqual([skillTwo]);
      expect(result.availableSkills.map((s) => s.name)).toEqual([
        "skill-one",
        "skill-three",
      ]);
    });

    it("exposes only summary fields in the catalog entries", () => {
      const result = resolveContextSkills({
        skillMode: "specific",
        skillIds: [],
        userSkills: [skillOne],
      });

      expect(result.selectedSkills).toEqual([]);
      expect(result.availableSkills).toEqual([
        {
          name: "skill-one",
          displayName: "Skill One",
          description: "First",
        },
      ]);
    });

    it("ignores the per-chat selection in specific mode", () => {
      const result = resolveContextSkills({
        skillMode: "specific",
        skillIds: ["sk-1"],
        userSkills: allSkills,
        chatSkillIds: ["sk-3"],
      });

      expect(result.selectedSkills).toEqual([skillOne]);
      expect(result.availableSkills.map((s) => s.name)).toEqual([
        "skill-two",
        "skill-three",
      ]);
    });

    it("returns an empty catalog when every skill is preloaded", () => {
      const result = resolveContextSkills({
        skillMode: "specific",
        skillIds: ["sk-1", "skill-two", "sk-3"],
        userSkills: allSkills,
      });

      expect(result.selectedSkills).toHaveLength(3);
      expect(result.availableSkills).toEqual([]);
    });

    it("ignores configured ids that match no user skill", () => {
      const result = resolveContextSkills({
        skillMode: "specific",
        skillIds: ["missing-id"],
        userSkills: allSkills,
      });

      expect(result.selectedSkills).toEqual([]);
      expect(result.availableSkills).toHaveLength(3);
    });
  });

  describe("mode dynamic", () => {
    it("preloads the per-chat selection and catalogs the rest", () => {
      const result = resolveContextSkills({
        skillMode: "dynamic",
        skillIds: ["sk-2"],
        userSkills: allSkills,
        chatSkillIds: ["sk-1"],
      });

      expect(result.selectedSkills).toEqual([skillOne]);
      expect(result.availableSkills.map((s) => s.name)).toEqual([
        "skill-two",
        "skill-three",
      ]);
    });

    it("catalogs every user skill when no per-chat selection is given", () => {
      const result = resolveContextSkills({
        skillMode: "dynamic",
        skillIds: [],
        userSkills: allSkills,
      });

      expect(result.selectedSkills).toEqual([]);
      expect(result.availableSkills).toHaveLength(3);
    });

    it("matches the per-chat selection by skill name", () => {
      const result = resolveContextSkills({
        skillMode: "dynamic",
        skillIds: [],
        userSkills: allSkills,
        chatSkillIds: ["skill-three"],
      });

      expect(result.selectedSkills).toEqual([skillThree]);
      expect(result.availableSkills.map((s) => s.name)).toEqual([
        "skill-one",
        "skill-two",
      ]);
    });

    it("ignores the entity skill ids in dynamic mode", () => {
      const result = resolveContextSkills({
        skillMode: "dynamic",
        skillIds: ["sk-1", "sk-2"],
        userSkills: allSkills,
      });

      expect(result.selectedSkills).toEqual([]);
      expect(result.availableSkills).toHaveLength(3);
    });
  });

  describe("empty inputs", () => {
    it("returns empty results for an empty user skill list in dynamic mode", () => {
      const result = resolveContextSkills({
        skillMode: "dynamic",
        skillIds: [],
        userSkills: [],
      });

      expect(result).toEqual({ availableSkills: [], selectedSkills: [] });
    });

    it("returns empty results for an empty user skill list in specific mode", () => {
      const result = resolveContextSkills({
        skillMode: "specific",
        skillIds: ["sk-1"],
        userSkills: [],
      });

      expect(result).toEqual({ availableSkills: [], selectedSkills: [] });
    });
  });

  describe("resolveSkillPromptSections", () => {
    it("formats preloaded skills and omits catalog when includeCatalog is false", () => {
      const sections = resolveSkillPromptSections({
        skillMode: "specific",
        skillIds: ["sk-1"],
        userSkills: [skillOne, skillTwo],
      });

      expect(sections).toHaveLength(1);
      expect(sections[0]).toContain("Skill One");
      expect(sections[0]).toContain("One body");
    });

    it("appends available skills catalog when includeCatalog is true", () => {
      const sections = resolveSkillPromptSections({
        skillMode: "specific",
        skillIds: ["sk-1"],
        userSkills: [skillOne, skillTwo],
        includeCatalog: true,
      });

      expect(sections).toHaveLength(2);
      expect(sections[1]).toContain("skill-two");
    });

    it("returns empty array when skillMode is none", () => {
      const sections = resolveSkillPromptSections({
        skillMode: "none",
        skillIds: ["sk-1"],
        userSkills: [skillOne],
        includeCatalog: true,
      });

      expect(sections).toEqual([]);
    });
  });

  describe("filterSkillRowsForScope", () => {
    const globalSkill = {
      ...skillOne,
      projectIds: [],
      agentIds: [],
    } as SkillRow;
    const projectSkill = {
      ...skillTwo,
      projectIds: ["proj-1"],
      agentIds: [],
    } as SkillRow;
    const agentSkill = {
      ...skillThree,
      projectIds: [],
      agentIds: ["agent-1"],
    } as SkillRow;
    const otherAgentSkill = {
      ...skillThree,
      id: "sk-4",
      name: "skill-four",
      projectIds: ["proj-2"],
      agentIds: ["agent-2"],
    } as SkillRow;

    it("returns only global skills when neither projectId nor agentId is provided", () => {
      const result = filterSkillRowsForScope(
        [globalSkill, projectSkill, agentSkill, otherAgentSkill],
        { projectId: null, agentId: null },
      );

      expect(result.map((s) => s.id)).toEqual(["sk-1"]);
    });

    it("includes global, matching project, and matching agent skills while excluding unrelated scopes", () => {
      const result = filterSkillRowsForScope(
        [globalSkill, projectSkill, agentSkill, otherAgentSkill],
        { projectId: "proj-1", agentId: "agent-1" },
      );

      expect(result.map((s) => s.id)).toEqual(["sk-1", "sk-2", "sk-3"]);
    });
  });
});