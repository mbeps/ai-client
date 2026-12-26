import { describe, expect, it } from "vitest";
import { REDACTED_HEADER_VALUE } from "@/config/workflow-redaction";
import { redactWorkflowForRole } from "@/lib/workflows/redact-workflow-for-role";
import type { WorkflowNode } from "@/types/workflows/workflow";

const baseWorkflow = {
  id: "wf-1",
  name: "Test Workflow",
  webhookSecret: "super-secret-hex",
};

const httpNodeWithHeaders: WorkflowNode = {
  id: "http-1",
  type: "http_request",
  name: "Call API",
  position: { x: 0, y: 0 },
  data: {
    kind: "http_request",
    variableName: "api",
    method: "POST",
    url: "https://api.example.com",
    headers: [
      { key: "Authorization", value: "Bearer secret" },
      { key: "X-Api-Key", value: "key-123" },
    ],
  },
};

const httpNodeEmptyHeaders: WorkflowNode = {
  id: "http-2",
  type: "http_request",
  name: "Public GET",
  position: { x: 100, y: 0 },
  data: {
    kind: "http_request",
    variableName: "pub",
    method: "GET",
    url: "https://example.com",
    headers: [],
  },
};

const aiNode: WorkflowNode = {
  id: "ai-1",
  type: "ai_step",
  name: "Step",
  position: { x: 200, y: 0 },
  data: {
    kind: "ai_step",
    variableName: "step1",
    prompt: "Hello",
    mcpServerIds: [],
    toolIds: [],
    requiresReview: false,
  },
};

describe("redactWorkflowForRole", () => {
  it("preserves webhookSecret and raw headers for owners", () => {
    const result = redactWorkflowForRole(baseWorkflow, true, [
      httpNodeWithHeaders,
      aiNode,
    ]);
    expect(result.workflow.webhookSecret).toBe("super-secret-hex");
    expect(result.nodes).toEqual([httpNodeWithHeaders, aiNode]);
  });

  it("nulls webhookSecret without nodes when caller is not owner", () => {
    const result = redactWorkflowForRole(baseWorkflow, false);
    expect(result.workflow.webhookSecret).toBeNull();
    expect(result.nodes).toBeUndefined();
  });

  it("nulls webhookSecret and masks http_request header values while preserving keys for non-owners", () => {
    const result = redactWorkflowForRole(baseWorkflow, false, [
      httpNodeWithHeaders,
      httpNodeEmptyHeaders,
      aiNode,
    ]);
    expect(result.workflow.webhookSecret).toBeNull();
    expect(result.nodes[0]).toEqual({
      ...httpNodeWithHeaders,
      data: {
        ...httpNodeWithHeaders.data,
        headers: [
          { key: "Authorization", value: REDACTED_HEADER_VALUE },
          { key: "X-Api-Key", value: REDACTED_HEADER_VALUE },
        ],
      },
    });
    expect(result.nodes[1]).toBe(httpNodeEmptyHeaders);
    expect(result.nodes[2]).toBe(aiNode);
  });
});
