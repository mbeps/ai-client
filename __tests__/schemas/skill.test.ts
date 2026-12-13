import { describe, expect, it } from "vitest";
import {
  bundledFilesSchema,
  createSkillSchema,
  skillSchema,
  updateSkillSchema,
} from "@/schemas/skill/skill";

describe("createSkillSchema", () => {
  it("accepts valid skill data", () => {
    const result = createSkillSchema.safeParse({
      name: "clean-code",
      displayName: "Clean Code",
      description: "Pragmatic coding standards - concise and direct.",
      content: "# Clean Code\nFollow simple patterns.",
      files: [{ path: "references/guide.md", content: "Guidelines here" }],
      enabled: true,
    });
    expect(result.success).toBe(true);
  });

  it("defaults files to empty array and enabled to true", () => {
    const result = createSkillSchema.safeParse({
      name: "frontend-design",
      displayName: "Frontend Design",
      description: "UI/UX best practices.",
      content: "Design beautiful interfaces.",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.files).toEqual([]);
      expect(result.data.enabled).toBe(true);
    }
  });

  it("rejects invalid skill slug name with uppercase or spaces", () => {
    const invalidNames = [
      "CleanCode",
      "clean code",
      "clean_code",
      "clean.code",
      "clean@code",
      "",
    ];
    for (const name of invalidNames) {
      const result = createSkillSchema.safeParse({
        name,
        displayName: "Clean Code",
        description: "Description",
        content: "Content",
      });
      expect(result.success).toBe(false);
    }
  });

  it("rejects slug longer than 64 characters", () => {
    const result = createSkillSchema.safeParse({
      name: "a".repeat(65),
      displayName: "Display",
      description: "Description",
      content: "Content",
    });
    expect(result.success).toBe(false);
  });

  it("rejects description longer than 500 characters", () => {
    const valid = createSkillSchema.safeParse({
      name: "my-skill",
      displayName: "Display",
      description: "d".repeat(500),
      content: "Content",
    });
    expect(valid.success).toBe(true);

    const invalid = createSkillSchema.safeParse({
      name: "my-skill",
      displayName: "Display",
      description: "d".repeat(501),
      content: "Content",
    });
    expect(invalid.success).toBe(false);
  });

  it("rejects empty displayName or content", () => {
    const emptyDisplayName = createSkillSchema.safeParse({
      name: "my-skill",
      displayName: "",
      description: "Desc",
      content: "Content",
    });
    expect(emptyDisplayName.success).toBe(false);

    const emptyContent = createSkillSchema.safeParse({
      name: "my-skill",
      displayName: "Name",
      description: "Desc",
      content: "",
    });
    expect(emptyContent.success).toBe(false);
  });

  it("accepts valid projectIds or assistantIds", () => {
    const withProject = createSkillSchema.safeParse({
      name: "proj-skill",
      displayName: "Project Skill",
      description: "Desc",
      content: "Content",
      projectIds: ["proj-1", "proj-2"],
    });
    expect(withProject.success).toBe(true);

    const withAssistant = createSkillSchema.safeParse({
      name: "asst-skill",
      displayName: "Assistant Skill",
      description: "Desc",
      content: "Content",
      assistantIds: ["asst-1", "asst-2"],
    });
    expect(withAssistant.success).toBe(true);
  });

  it("accepts when both projectIds and assistantIds are provided", () => {
    const dual = createSkillSchema.safeParse({
      name: "dual-skill",
      displayName: "Dual Skill",
      description: "Desc",
      content: "Content",
      projectIds: ["proj-1"],
      assistantIds: ["asst-1"],
    });
    expect(dual.success).toBe(true);
  });
});

describe("updateSkillSchema", () => {
  it("accepts partial updates", () => {
    const result = updateSkillSchema.safeParse({
      displayName: "Updated Name",
      enabled: false,
    });
    expect(result.success).toBe(true);
  });

  it("accepts updating projectIds or assistantIds", () => {
    const updateProj = updateSkillSchema.safeParse({
      projectIds: ["proj-2"],
    });
    expect(updateProj.success).toBe(true);

    const updateAsst = updateSkillSchema.safeParse({
      assistantIds: ["asst-2"],
    });
    expect(updateAsst.success).toBe(true);
  });

  it("accepts update when both projectIds and assistantIds are provided", () => {
    const dual = updateSkillSchema.safeParse({
      projectIds: ["proj-1"],
      assistantIds: ["asst-1"],
    });
    expect(dual.success).toBe(true);
  });

  it("does not inject default projectIds or assistantIds on partial updates", () => {
    const parsed = updateSkillSchema.parse({ displayName: "Only Name" });
    expect(parsed.projectIds).toBeUndefined();
    expect(parsed.assistantIds).toBeUndefined();
    expect(parsed.agentIds).toBeUndefined();
  });

  it("rejects SKILL.md and duplicate case-insensitive paths in files", () => {
    const withBody = updateSkillSchema.safeParse({
      files: [{ path: "SKILL.md", content: "body" }],
    });
    expect(withBody.success).toBe(false);

    const withDupes = updateSkillSchema.safeParse({
      files: [
        { path: "references/Guide.md", content: "a" },
        { path: "references/guide.md", content: "b" },
      ],
    });
    expect(withDupes.success).toBe(false);

    const withAncestor = bundledFilesSchema.safeParse([
      { path: "references", content: "a" },
      { path: "references/guide.md", content: "b" },
    ]);
    expect(withAncestor.success).toBe(false);
  });

  it("validates slug if name is provided in update", () => {
    const invalid = updateSkillSchema.safeParse({
      name: "Invalid Slug",
    });
    expect(invalid.success).toBe(false);
  });

  it("rejects description longer than 500 characters in update", () => {
    const invalid = updateSkillSchema.safeParse({
      description: "d".repeat(501),
    });
    expect(invalid.success).toBe(false);

    const valid = updateSkillSchema.safeParse({
      description: "d".repeat(500),
    });
    expect(valid.success).toBe(true);
  });
});

describe("skillSchema", () => {
  it("validates full stored skill object", () => {
    const result = skillSchema.safeParse({
      id: "123e4567-e89b-12d3-a456-426614174000",
      userId: "user-123",
      name: "clean-code",
      displayName: "Clean Code",
      description: "Standards.",
      content: "# Content",
      files: [],
      enabled: true,
      projectIds: ["proj-1"],
      assistantIds: ["asst-1"],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect(result.success).toBe(true);
  });
});
