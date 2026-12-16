import { describe, expect, it } from "vitest";
import {
  createProjectSchema,
  projectSchema,
  renameProjectSchema,
  updateProjectSchema,
} from "@/schemas/project/project";

// ---------------------------------------------------------------------------
// createProjectSchema
// ---------------------------------------------------------------------------
describe("createProjectSchema", () => {
  it("accepts valid minimal data (name only)", () => {
    const result = createProjectSchema.safeParse({ name: "My Project" });
    expect(result.success).toBe(true);
  });

  it("accepts valid full data", () => {
    const result = createProjectSchema.safeParse({
      name: "My Project",
      description: "A project description",
      globalPrompt: "You are an expert.",
    });
    expect(result.success).toBe(true);
  });

  it("rejects empty name", () => {
    const result = createProjectSchema.safeParse({ name: "" });
    expect(result.success).toBe(false);
  });

  it("rejects name longer than 100 characters", () => {
    const result = createProjectSchema.safeParse({ name: "n".repeat(101) });
    expect(result.success).toBe(false);
  });

  it("accepts name exactly 100 characters", () => {
    const result = createProjectSchema.safeParse({ name: "n".repeat(100) });
    expect(result.success).toBe(true);
  });

  it("accepts valid promptMode and promptIds updates", () => {
    const result = updateProjectSchema.safeParse({
      promptMode: "none",
      promptIds: [],
    });
    expect(result.success).toBe(true);
  });

  it("rejects description longer than 500 characters", () => {
    const result = createProjectSchema.safeParse({
      name: "Valid",
      description: "d".repeat(501),
    });
    expect(result.success).toBe(false);
  });

  it("accepts description exactly 500 characters", () => {
    const result = createProjectSchema.safeParse({
      name: "Valid",
      description: "d".repeat(500),
    });
    expect(result.success).toBe(true);
  });

  it("accepts valid promptMode and promptIds", () => {
    const result = createProjectSchema.safeParse({
      name: "Valid",
      promptMode: "specific",
      promptIds: ["prompt-1", "prompt-2"],
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid promptMode", () => {
    const result = createProjectSchema.safeParse({
      name: "Valid",
      promptMode: "invalid-mode",
    });
    expect(result.success).toBe(false);
  });

  it("rejects globalPrompt longer than 10 000 characters", () => {
    const result = createProjectSchema.safeParse({
      name: "Valid",
      globalPrompt: "p".repeat(10001),
    });
    expect(result.success).toBe(false);
  });

  it("accepts globalPrompt exactly 10 000 characters", () => {
    const result = createProjectSchema.safeParse({
      name: "Valid",
      globalPrompt: "p".repeat(10000),
    });
    expect(result.success).toBe(true);
  });

  it("omits optional fields without error", () => {
    const result = createProjectSchema.safeParse({ name: "Valid" });
    expect(result.success).toBe(true);
  });

  it("validates knowledgebaseId as UUID, empty string, or null", () => {
    expect(
      createProjectSchema.safeParse({
        name: "Valid",
        knowledgebaseId: "550e8400-e29b-41d4-a716-446655440000",
      }).success,
    ).toBe(true);
    expect(
      createProjectSchema.safeParse({ name: "Valid", knowledgebaseId: "" })
        .success,
    ).toBe(true);
    expect(
      createProjectSchema.safeParse({ name: "Valid", knowledgebaseId: null })
        .success,
    ).toBe(true);
    expect(
      createProjectSchema.safeParse({
        name: "Valid",
        knowledgebaseId: "not-a-uuid",
      }).success,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// updateProjectSchema
// ---------------------------------------------------------------------------
describe("updateProjectSchema", () => {
  it("accepts empty object — all fields optional", () => {
    const result = updateProjectSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it("accepts only name update", () => {
    const result = updateProjectSchema.safeParse({ name: "New Name" });
    expect(result.success).toBe(true);
  });

  it("accepts only globalPrompt update", () => {
    const result = updateProjectSchema.safeParse({
      globalPrompt: "Updated prompt.",
    });
    expect(result.success).toBe(true);
  });

  it("rejects name longer than 100 characters", () => {
    const result = updateProjectSchema.safeParse({ name: "n".repeat(101) });
    expect(result.success).toBe(false);
  });

  it("accepts valid promptMode and promptIds updates", () => {
    const result = updateProjectSchema.safeParse({
      promptMode: "none",
      promptIds: [],
    });
    expect(result.success).toBe(true);
  });

  it("rejects description longer than 500 characters", () => {
    const result = updateProjectSchema.safeParse({
      description: "d".repeat(501),
    });
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// renameProjectSchema
// ---------------------------------------------------------------------------
describe("renameProjectSchema", () => {
  it("accepts valid name", () => {
    const result = renameProjectSchema.safeParse({ name: "Renamed Project" });
    expect(result.success).toBe(true);
  });

  it("rejects empty name", () => {
    const result = renameProjectSchema.safeParse({ name: "" });
    expect(result.success).toBe(false);
  });

  it("rejects name longer than 100 characters", () => {
    const result = renameProjectSchema.safeParse({ name: "x".repeat(101) });
    expect(result.success).toBe(false);
  });

  it("rejects missing name field", () => {
    const result = renameProjectSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});

describe("projectSchema", () => {
  it("validates full project object", () => {
    const result = projectSchema.safeParse({
      id: "550e8400-e29b-41d4-a716-446655440000",
      userId: "user-1",
      name: "Project",
      description: "Description",
      globalPrompt: "Prompt",
      tools: [],
      skillMode: "dynamic",
      skillIds: [],
      promptMode: "all",
      promptIds: [],
      knowledgebaseId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect(result.success).toBe(true);
  });
});
