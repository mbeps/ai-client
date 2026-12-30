import { describe, expect, it } from "vitest";
import {
  approveWorkflowRunSchema,
  createWorkflowRunSchema,
  createWorkflowSchema,
  structuredOutputFieldSchema,
  structuredOutputSchema,
  updateWorkflowSchema,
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

describe("if_condition regex validation", () => {
  it("accepts valid regex and rejects invalid regex in rules", () => {
    const valid = workflowNodeSchema.safeParse({
      id: "if-1",
      type: "if_condition",
      name: "Check regex",
      position: { x: 0, y: 0 },
      data: {
        kind: "if_condition",
        variableName: "check",
        evaluationMode: "deterministic",
        logic: "and",
        rules: [
          {
            id: "r1",
            leftTemplate: "{{x}}",
            operator: "regex",
            rightValue: "^ok$",
          },
        ],
      },
    });
    expect(valid.success).toBe(true);

    const invalid = workflowNodeSchema.safeParse({
      id: "if-1",
      type: "if_condition",
      name: "Check regex",
      position: { x: 0, y: 0 },
      data: {
        kind: "if_condition",
        variableName: "check",
        evaluationMode: "deterministic",
        logic: "and",
        rules: [
          {
            id: "r1",
            leftTemplate: "{{x}}",
            operator: "regex",
            rightValue: "[unclosed",
          },
        ],
      },
    });
    expect(invalid.success).toBe(false);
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

describe("shared 256 KB JSON payload validator", () => {
  const RUN_UUID = "00000000-0000-4000-8000-000000000001";
  const WF_UUID = "00000000-0000-4000-8000-000000000002";

  it("accepts small userInput and initialData payloads", () => {
    expect(
      approveWorkflowRunSchema.safeParse({
        runId: RUN_UUID,
        nodeId: "node-1",
        approved: true,
        userInput: { note: "Looks good", count: 3, flags: ["ok"] },
      }).success,
    ).toBe(true);
    expect(
      createWorkflowRunSchema.safeParse({
        workflowId: WF_UUID,
        initialData: { topic: "Q4" },
      }).success,
    ).toBe(true);
  });

  it("rejects userInput and initialData exceeding 256 KB", () => {
    const oversized = { blob: "x".repeat(257 * 1024) };

    const approveRes = approveWorkflowRunSchema.safeParse({
      runId: RUN_UUID,
      nodeId: "node-1",
      approved: true,
      userInput: oversized,
    });
    expect(approveRes.success).toBe(false);

    const createRes = createWorkflowRunSchema.safeParse({
      workflowId: WF_UUID,
      initialData: oversized,
    });
    expect(createRes.success).toBe(false);
  });
});

describe("structuredOutputFieldSchema and structuredOutputSchema", () => {
  it("accepts non-object_array fields without itemFields", () => {
    const result = structuredOutputFieldSchema.safeParse({
      id: "f1",
      name: "summary",
      type: "string",
      required: true,
    });
    expect(result.success).toBe(true);
  });

  it("rejects reserved structured output field names including prototype keys", () => {
    for (const reserved of [
      "text",
      "data",
      "artifact",
      "outputAttachmentId",
      "__proto__",
      "constructor",
      "prototype",
    ]) {
      const result = structuredOutputFieldSchema.safeParse({
        id: "f1",
        name: reserved,
        type: "string",
        required: false,
      });
      expect(result.success).toBe(false);
    }
  });

  it("rejects object_array with missing or empty itemFields", () => {
    expect(
      structuredOutputFieldSchema.safeParse({
        id: "f1",
        name: "items",
        type: "object_array",
        required: true,
      }).success,
    ).toBe(false);

    expect(
      structuredOutputFieldSchema.safeParse({
        id: "f1",
        name: "items",
        type: "object_array",
        required: true,
        itemFields: [],
      }).success,
    ).toBe(false);
  });

  it("accepts object_array with unique itemFields and rejects duplicates", () => {
    const valid = structuredOutputFieldSchema.safeParse({
      id: "f1",
      name: "items",
      type: "object_array",
      required: true,
      itemFields: [
        { id: "s1", name: "title", type: "string", required: true },
        { id: "s2", name: "score", type: "number", required: false },
      ],
    });
    expect(valid.success).toBe(true);

    const dup = structuredOutputFieldSchema.safeParse({
      id: "f1",
      name: "items",
      type: "object_array",
      required: true,
      itemFields: [
        { id: "s1", name: "title", type: "string", required: true },
        { id: "s2", name: "title", type: "number", required: false },
      ],
    });
    expect(dup.success).toBe(false);
  });

  it("accepts unique top-level fields and rejects duplicates", () => {
    const valid = structuredOutputSchema.safeParse({
      fields: [
        { id: "f1", name: "alpha", type: "string", required: true },
        { id: "f2", name: "beta", type: "boolean", required: false },
      ],
    });
    expect(valid.success).toBe(true);

    const dup = structuredOutputSchema.safeParse({
      fields: [
        { id: "f1", name: "alpha", type: "string", required: true },
        { id: "f2", name: "alpha", type: "number", required: false },
      ],
    });
    expect(dup.success).toBe(false);
  });
});

describe("workflowNodeSchema type/kind matching", () => {
  it("rejects mismatched node type and data.kind", () => {
    const result = workflowNodeSchema.safeParse({
      id: "n1",
      type: "manual_trigger",
      name: "Mismatched",
      position: { x: 0, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "ui1",
        templateName: "",
        stateBindings: [],
      },
    });
    expect(result.success).toBe(false);
  });
});

describe("createWorkflowSchema and updateWorkflowSchema", () => {
  const makeTriggerNode = (id: string, variableName: string) => ({
    id,
    type: "manual_trigger" as const,
    name: `Node ${id}`,
    position: { x: 0, y: 0 },
    data: {
      kind: "manual_trigger" as const,
      variableName,
    },
  });

  it("accepts createWorkflowSchema without nodes and with unique node variableNames", () => {
    expect(
      createWorkflowSchema.safeParse({
        name: "My Workflow",
        description: null,
      }).success,
    ).toBe(true);

    expect(
      createWorkflowSchema.safeParse({
        name: "My Workflow",
        description: "desc",
        nodes: [makeTriggerNode("n1", "trigger"), makeTriggerNode("n2", "t2")],
      }).success,
    ).toBe(true);
  });

  it("rejects workflows with more than ten schedule triggers", () => {
    const Nodes = Array.from({ length: 11 }, (_, Index) => ({
      ...makeTriggerNode(`schedule-${Index}`, `schedule_${Index}`),
      type: "schedule_trigger",
      data: {
        kind: "schedule_trigger",
        variableName: `schedule_${Index}`,
        cronExpression: "0 9 * * *",
        timezone: "UTC",
        enabled: true,
      },
    }));
    const Result = createWorkflowSchema.safeParse({
      name: "Scheduled Workflow",
      description: null,
      nodes: Nodes,
    });
    expect(Result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ["nodes"],
        message: expect.stringContaining("at most 10 schedule triggers"),
      }),
    );
  });

  it("rejects createWorkflowSchema with duplicate node variableNames", () => {
    const result = createWorkflowSchema.safeParse({
      name: "My Workflow",
      description: null,
      nodes: [makeTriggerNode("n1", "dup"), makeTriggerNode("n2", "dup")],
    });
    expect(result.success).toBe(false);
  });

  it("rejects updateWorkflowSchema when edges are provided without nodes", () => {
    const result = updateWorkflowSchema.safeParse({
      edges: [
        {
          id: "e1",
          sourceNodeId: "n1",
          targetNodeId: "n2",
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("accepts updateWorkflowSchema with edges and unique nodes, rejects duplicate variableNames", () => {
    const valid = updateWorkflowSchema.safeParse({
      nodes: [makeTriggerNode("n1", "start"), makeTriggerNode("n2", "second")],
      edges: [
        {
          id: "e1",
          sourceNodeId: "n1",
          targetNodeId: "n2",
        },
      ],
    });
    expect(valid.success).toBe(true);

    const dup = updateWorkflowSchema.safeParse({
      nodes: [makeTriggerNode("n1", "same"), makeTriggerNode("n2", "same")],
      edges: [],
    });
    expect(dup.success).toBe(false);
  });
});
