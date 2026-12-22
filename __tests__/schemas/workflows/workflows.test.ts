import { describe, expect, it } from "vitest";
import {
  workflowCanvasConfigSchema,
  workflowNodeSchema,
} from "@/schemas/workflows/workflow";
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

describe("render_ui workflowNodeSchema", () => {
  it("accepts a valid render_ui node payload", () => {
    const result = workflowNodeSchema.safeParse({
      id: "node-ui-1",
      type: "render_ui",
      name: "Render Dashboard",
      position: { x: 100, y: 120 },
      data: {
        kind: "render_ui",
        variableName: "dashboard",
        templateName: "sales-summary",
        title: "Q4 Sales",
        stateBindings: [{ key: "rows", valueTemplate: "{{step1.items}}" }],
        waitForInput: true,
      },
    });
    expect(result.success).toBe(true);
  });

  it("rejects forbidden prototype-pollution keys in stateBindings", () => {
    for (const forbiddenKey of ["__proto__", "constructor", "prototype"]) {
      const result = workflowNodeSchema.safeParse({
        id: "node-ui-1",
        type: "render_ui",
        name: "Render Dashboard",
        position: { x: 0, y: 0 },
        data: {
          kind: "render_ui",
          variableName: "dashboard",
          templateName: "sales-summary",
          stateBindings: [{ key: forbiddenKey, valueTemplate: "{{step1.x}}" }],
        },
      });
      expect(result.success).toBe(false);
    }
  });

  it("rejects more than 50 stateBindings", () => {
    const tooMany = Array.from({ length: 51 }, (_, i) => ({
      key: `k${i}`,
      valueTemplate: "{{step1.x}}",
    }));
    const result = workflowNodeSchema.safeParse({
      id: "node-ui-1",
      type: "render_ui",
      name: "Render Dashboard",
      position: { x: 0, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "dashboard",
        templateName: "sales-summary",
        stateBindings: tooMany,
      },
    });
    expect(result.success).toBe(false);
  });
});
