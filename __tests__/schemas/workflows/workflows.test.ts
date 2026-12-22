import { describe, expect, it } from "vitest";
import { workflowCanvasConfigSchema } from "@/schemas/workflows/workflow";
import { translateRequestSchema } from "@/schemas/workflows/workflows";

describe("translateRequestSchema", () => {
  it("validates valid translation request", () => {
    const result = translateRequestSchema.safeParse({
      sourceLanguage: "English",
      targetLanguage: "Spanish",
      text: "Hello",
    });
    expect(result.success).toBe(true);
  });

  it("rejects missing target language or text", () => {
    const result = translateRequestSchema.safeParse({
      sourceLanguage: "English",
      targetLanguage: "",
      text: "",
    });
    expect(result.success).toBe(false);
  });
});

describe("workflowCanvasConfigSchema", () => {
  it("accepts 'ui' in allowedTypes and defaultType", () => {
    const result = workflowCanvasConfigSchema.safeParse({
      enabled: true,
      allowedTypes: ["markdown", "ui"],
      defaultType: "ui",
      sharedCanvas: true,
    });
    expect(result.success).toBe(true);
  });
});
