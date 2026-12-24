import { describe, expect, it } from "vitest";
import {
  approveWorkflowRunSchema,
  createWorkflowRunSchema,
  createWorkflowSchema,
  renameWorkflowSchema,
  updateWorkflowSchema,
  variableNameField,
  workflowApprovalConfigSchema,
  workflowCanvasConfigSchema,
  workflowEdgeSchema,
  workflowNodeSchema,
  structuredOutputFieldSchema,
  structuredOutputSchema,
} from "@/schemas/workflows/workflow";

describe("Workflow Schemas", () => {
  it("validates structured output names and object-array subfields", () => {
    const field = { id: "1", name: "items", type: "object_array", required: true };
    const subfield = { id: "s1", name: "label", type: "string", required: true };
    expect(structuredOutputFieldSchema.safeParse({ ...field, name: "text" }).success).toBe(false);
    expect(structuredOutputFieldSchema.safeParse({ ...field, type: "string" }).success).toBe(true);
    expect(structuredOutputFieldSchema.safeParse(field).success).toBe(false);
    expect(structuredOutputFieldSchema.safeParse({ ...field, itemFields: [] }).success).toBe(false);
    expect(structuredOutputFieldSchema.safeParse({ ...field, itemFields: [subfield] }).success).toBe(true);
    const duplicate = structuredOutputFieldSchema.safeParse({ ...field, itemFields: [subfield, { ...subfield, id: "s2" }] });
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) expect(duplicate.error.issues[0].message).toContain("Duplicate subfield");
  });

  it("rejects duplicate top-level structured output names", () => {
    const field = { id: "1", name: "answer", type: "string", required: true };
    expect(structuredOutputSchema.safeParse({ fields: [field] }).success).toBe(true);
    const result = structuredOutputSchema.safeParse({ fields: [field, { ...field, id: "2" }] });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].message).toContain("Duplicate field");
  });

  it("limits workflow run initial data by UTF-8 byte size", () => {
    const workflowId = "11111111-1111-4111-8111-111111111111";
    expect(createWorkflowRunSchema.safeParse({ workflowId, initialData: { value: "hello" } }).success).toBe(true);
    expect(createWorkflowRunSchema.safeParse({ workflowId, initialData: { value: "é".repeat(131072) } }).success).toBe(false);
  });
  it("validates variableNameField identifiers", () => {
    expect(variableNameField.parse("step1")).toBe("step1");
    expect(variableNameField.parse("_trigger_1")).toBe("_trigger_1");
    expect(() => variableNameField.parse("1step")).toThrow();
    expect(() => variableNameField.parse("step-1")).toThrow();
    expect(() => variableNameField.parse("")).toThrow();
    expect(() => variableNameField.parse("a".repeat(65))).toThrow();
  });

  it("validates workflowCanvasConfigSchema and workflowApprovalConfigSchema", () => {
    const canvas = workflowCanvasConfigSchema.parse({
      enabled: true,
      allowedTypes: ["markdown", "spreadsheet"],
      defaultType: "markdown",
    });
    expect(canvas.enabled).toBe(true);
    expect(canvas.allowedTypes).toEqual(["markdown", "spreadsheet"]);

    const approval = workflowApprovalConfigSchema.parse({
      defaultReviewGate: "before",
      toolApprovalMode: "ask",
      autoApprovedTools: ["search_web"],
    });
    expect(approval.defaultReviewGate).toBe("before");
    expect(approval.toolApprovalMode).toBe("ask");
    expect(approval.autoApprovedTools).toEqual(["search_web"]);
  });

  it("validates all 5 workflow node types", () => {
    const nodes = [
      {
        id: "n1",
        type: "manual_trigger",
        name: "Manual Trigger",
        position: { x: 0, y: 0 },
        data: {
          kind: "manual_trigger",
          variableName: "manual",
          requiresFileUpload: false,
        },
      },
      {
        id: "n2",
        type: "webhook_trigger",
        name: "Webhook",
        position: { x: 100, y: 0 },
        data: {
          kind: "webhook_trigger",
          variableName: "webhook",
          secretHeaderName: "x-webhook-secret",
          samplePayload: '{"ok":true}',
        },
      },
      {
        id: "n3",
        type: "ai_step",
        name: "AI Step",
        position: { x: 200, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "step1",
          prompt: "Summarize {{webhook.body}}",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: true,
          reviewTiming: "after",
          toolApprovalMode: "ask",
          canvasMode: "markdown",
        },
      },
      {
        id: "n4",
        type: "if_condition",
        name: "Branch",
        position: { x: 300, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "branch1",
          evaluationMode: "deterministic",
          logic: "and",
          rules: [
            {
              id: "r1",
              leftTemplate: "{{step1.text}}",
              operator: "contains",
              rightValue: "urgent",
            },
          ],
        },
      },
      {
        id: "n5",
        type: "http_request",
        name: "Notify",
        position: { x: 400, y: 0 },
        data: {
          kind: "http_request",
          variableName: "notify",
          method: "POST",
          url: "https://example.com/hook",
          headers: [{ key: "Content-Type", value: "application/json" }],
          body: '{"text":"{{step1.text}}"}',
          timeoutMs: 5000,
          requiresReview: false,
        },
      },
      {
        id: "n6",
        type: "schedule_trigger",
        name: "Daily Schedule",
        position: { x: 0, y: 120 },
        data: {
          kind: "schedule_trigger",
          variableName: "dailySchedule",
          cronExpression: "0 9 * * 1-5",
          timezone: "America/New_York",
          enabled: true,
          samplePayload: '{"source":"cron"}',
        },
      },
    ];

    for (const n of nodes) {
      expect(workflowNodeSchema.parse(n).id).toBe(n.id);
    }
  });

  it("rejects mismatched node type and data.kind", () => {
    expect(() =>
      workflowNodeSchema.parse({
        id: "n1",
        type: "ai_step",
        name: "Mismatch",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "manual" },
      }),
    ).toThrow();
  });

  it("validates workflowEdgeSchema defaults", () => {
    const edge = workflowEdgeSchema.parse({
      id: "e1",
      sourceNodeId: "n1",
      targetNodeId: "n2",
    });
    expect(edge.sourceHandle).toBe("main");
    expect(edge.targetHandle).toBe("main");
  });

  it("rejects duplicate variableName across nodes in createWorkflowSchema and updateWorkflowSchema", () => {
    const duplicateNodes = [
      {
        id: "n1",
        type: "manual_trigger" as const,
        name: "Trigger",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger" as const, variableName: "dupVar" },
      },
      {
        id: "n2",
        type: "ai_step" as const,
        name: "Step",
        position: { x: 200, y: 0 },
        data: {
          kind: "ai_step" as const,
          variableName: "dupVar",
          prompt: "Do it",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      },
    ];

    const createRes = createWorkflowSchema.safeParse({
      name: "Dup Workflow",
      nodes: duplicateNodes,
    });
    expect(createRes.success).toBe(false);

    const updateRes = updateWorkflowSchema.safeParse({
      nodes: duplicateNodes,
    });
    expect(updateRes.success).toBe(false);
  });

  it("does not inject default values on partial updateWorkflowSchema", () => {
    const parsed = updateWorkflowSchema.parse({ name: "Renamed Only" });
    expect(parsed.name).toBe("Renamed Only");
    expect(parsed.tools).toBeUndefined();
    expect(parsed.skillMode).toBeUndefined();
    expect(parsed.skillIds).toBeUndefined();
    expect(parsed.knowledgeBaseIds).toBeUndefined();
    expect(parsed.subagentIds).toBeUndefined();
    expect(parsed.requiresFileUpload).toBeUndefined();
    expect(parsed.canvasConfig).toBeUndefined();
    expect(parsed.approvalConfig).toBeUndefined();
    expect(parsed.nodes).toBeUndefined();
    expect(parsed.edges).toBeUndefined();
  });

  it("validates renameWorkflowSchema, createWorkflowRunSchema, and approveWorkflowRunSchema", () => {
    expect(renameWorkflowSchema.parse({ name: "My Flow" }).name).toBe(
      "My Flow",
    );
    expect(() => renameWorkflowSchema.parse({ name: "" })).toThrow();

    const run = createWorkflowRunSchema.parse({
      workflowId: "550e8400-e29b-41d4-a716-446655440000",
      dryRun: true,
    });
    expect(run.inputAttachmentIds).toEqual([]);
    expect(run.dryRun).toBe(true);

    const approval = approveWorkflowRunSchema.parse({
      runId: "550e8400-e29b-41d4-a716-446655440001",
      nodeId: "node-1",
      gateId: "gate-1",
      approved: true,
      feedback: "Looks good",
      toolDecisions: [{ approvalId: "app-1", approved: false }],
    });
    expect(approval.approved).toBe(true);
    expect(approval.gateId).toBe("gate-1");
    expect(approval.toolDecisions).toHaveLength(1);
  });

  it("enforces HTTP token rules for webhook secretHeaderName and requires nodes when updating edges", () => {
    expect(
      workflowNodeSchema.safeParse({
        id: "wh-1",
        type: "webhook_trigger",
        name: "Hook",
        position: { x: 0, y: 0 },
        data: {
          kind: "webhook_trigger",
          variableName: "webhook",
          secretHeaderName: " x-custom-sig ",
        },
      }).success,
    ).toBe(true);

    expect(
      workflowNodeSchema.safeParse({
        id: "wh-bad",
        type: "webhook_trigger",
        name: "Hook",
        position: { x: 0, y: 0 },
        data: {
          kind: "webhook_trigger",
          variableName: "webhook",
          secretHeaderName: "bad header name",
        },
      }).success,
    ).toBe(false);

    const edgesWithoutNodes = updateWorkflowSchema.safeParse({
      edges: [{ id: "e1", sourceNodeId: "n1", targetNodeId: "n2" }],
    });
    expect(edgesWithoutNodes.success).toBe(false);
  });

  it("supports 255-char modelId across workflow and nodes, and nullable clear fields on workflow (DB-19, SW-15)", () => {
    const model255 = "openrouter/anthropic/claude-3.7-sonnet-" + "x".repeat(216);
    expect(model255).toHaveLength(255);
    const model256 = model255 + "x";

    expect(
      createWorkflowSchema.safeParse({
        name: "Clearable Flow",
        description: null,
        globalContext: null,
        modelId: null,
      }).success,
    ).toBe(true);

    expect(
      updateWorkflowSchema.safeParse({
        description: null,
        globalContext: null,
        modelId: null,
      }).success,
    ).toBe(true);

    expect(
      createWorkflowSchema.safeParse({
        name: "Long Model Flow",
        modelId: model255,
        nodes: [
          {
            id: "n1",
            type: "ai_step",
            name: "AI",
            position: { x: 0, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "s1",
              prompt: "Hi",
              modelId: model255,
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
          {
            id: "n2",
            type: "if_condition",
            name: "If",
            position: { x: 100, y: 0 },
            data: {
              kind: "if_condition",
              variableName: "c1",
              evaluationMode: "llm",
              logic: "and",
              rules: [],
              modelId: model255,
            },
          },
          {
            id: "n3",
            type: "filter",
            name: "Filter",
            position: { x: 200, y: 0 },
            data: {
              kind: "filter",
              variableName: "f1",
              itemsTemplate: "{{s1.items}}",
              evaluationMode: "llm",
              logic: "and",
              rules: [],
              modelId: model255,
            },
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      createWorkflowSchema.safeParse({
        name: "Too Long Model Flow",
        modelId: model256,
      }).success,
    ).toBe(false);
  });

  it("validates schedule_trigger cron, timezone, and max 10 schedules per workflow", () => {
    expect(
      workflowNodeSchema.safeParse({
        id: "s-bad-cron",
        type: "schedule_trigger",
        name: "Bad Cron",
        position: { x: 0, y: 0 },
        data: {
          kind: "schedule_trigger",
          variableName: "schedBad",
          cronExpression: "99 * * * *",
          timezone: "UTC",
          enabled: true,
        },
      }).success,
    ).toBe(false);

    expect(
      workflowNodeSchema.safeParse({
        id: "s-bad-tz",
        type: "schedule_trigger",
        name: "Bad TZ",
        position: { x: 0, y: 0 },
        data: {
          kind: "schedule_trigger",
          variableName: "schedBadTz",
          cronExpression: "0 9 * * *",
          timezone: "Mars/Base",
          enabled: true,
        },
      }).success,
    ).toBe(false);

    const elevenSchedules = Array.from({ length: 11 }, (_, idx) => ({
      id: `s-${idx}`,
      type: "schedule_trigger" as const,
      name: `Schedule ${idx}`,
      position: { x: 0, y: idx * 80 },
      data: {
        kind: "schedule_trigger" as const,
        variableName: `schedule_${idx}`,
        cronExpression: "0 9 * * *",
        timezone: "UTC",
        enabled: true,
      },
    }));

    expect(
      createWorkflowSchema.safeParse({
        name: "Too Many Schedules",
        nodes: elevenSchedules,
      }).success,
    ).toBe(false);

    expect(
      updateWorkflowSchema.safeParse({
        nodes: elevenSchedules,
      }).success,
    ).toBe(false);
  });
});
