import { describe, expect, it } from "vitest";
import { REDACTED_HEADER_VALUE } from "@/config/workflow-redaction";
import { ERROR_CODE } from "@/lib/error/error-code";
import { assertWorkflowNodeReferencesUnchanged } from "@/lib/workflows/assert-node-references-unchanged";
import type { WorkflowNode } from "@/types/workflows/workflow";

function makeAiNode(
  id: string,
  overrides: Partial<Extract<WorkflowNode["data"], { kind: "ai_step" }>> = {},
): WorkflowNode {
  return {
    id,
    type: "ai_step",
    name: "AI Step",
    position: { x: 0, y: 0 },
    data: {
      kind: "ai_step",
      variableName: "step1",
      prompt: "Do work",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: false,
      ...overrides,
    },
  };
}

function makeScheduleNode(
  id: string,
  cronExpression = "0 9 * * *",
): WorkflowNode {
  return {
    id,
    type: "schedule_trigger",
    name: "Schedule",
    position: { x: 0, y: 0 },
    data: {
      kind: "schedule_trigger",
      variableName: "sched",
      cronExpression,
      timezone: "UTC",
      enabled: true,
    },
  };
}

describe("assertWorkflowNodeReferencesUnchanged", () => {
  it("allows editing prompt/position when references are unchanged", () => {
    const existing = [
      makeAiNode("n1", {
        agentId: "agent-1",
        modelId: "model-1",
        mcpServerIds: ["srv-b", "srv-a"],
        toolIds: ["t2", "t1"],
        knowledgeBaseIds: ["kb-1"],
        skillMode: "specific",
        skillIds: ["sk-1"],
        subagentIds: ["sub-1"],
      }),
      makeScheduleNode("s1"),
    ];
    const next = [
      makeAiNode("n1", {
        prompt: "Updated prompt",
        agentId: "agent-1",
        modelId: "model-1",
        mcpServerIds: ["srv-a", "srv-b"],
        toolIds: ["t1", "t2"],
        knowledgeBaseIds: ["kb-1"],
        skillMode: "specific",
        skillIds: ["sk-1"],
        subagentIds: ["sub-1"],
      }),
      makeScheduleNode("s1"),
    ];

    expect(assertWorkflowNodeReferencesUnchanged(existing, next)).toEqual({
      ok: true,
      value: true,
    });
  });

  it("locks credential-bearing http_request URLs to their redacted form even without headers", () => {
    const existing: WorkflowNode[] = [
      {
        id: "h1",
        type: "http_request",
        name: "HTTP",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request",
          variableName: "h1",
          method: "GET",
          url: "https://api.example.com/data?api_key=secret",
          headers: [],
        },
      },
    ];
    const tampered: WorkflowNode[] = [
      {
        ...existing[0]!,
        data: {
          ...existing[0]!.data,
          kind: "http_request",
          method: "GET",
          url: "https://api.example.com/data?api_key=attacker",
          headers: [],
        },
      },
    ];
    expect(assertWorkflowNodeReferencesUnchanged(existing, tampered).ok).toBe(
      false,
    );
    const roundTripped: WorkflowNode[] = [
      {
        ...existing[0]!,
        data: {
          ...existing[0]!.data,
          kind: "http_request",
          method: "GET",
          url: `https://api.example.com/data?api_key=${REDACTED_HEADER_VALUE}`,
          headers: [],
        },
      },
    ];
    expect(assertWorkflowNodeReferencesUnchanged(existing, roundTripped).ok).toBe(
      true,
    );
  });

  it("allows adding a new node with no references and plain nodes", () => {
    const existing: WorkflowNode[] = [];
    const next: WorkflowNode[] = [
      makeAiNode("n-new"),
      {
        id: "cond-1",
        type: "if_condition",
        name: "If",
        position: { x: 0, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "c1",
          evaluationMode: "deterministic",
          logic: "and",
          rules: [],
        },
      },
      {
        id: "http-1",
        type: "http_request",
        name: "HTTP",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request",
          variableName: "h1",
          method: "GET",
          url: "https://example.com",
          headers: [],
        },
      },
    ];

    expect(assertWorkflowNodeReferencesUnchanged(existing, next)).toEqual({
      ok: true,
      value: true,
    });
  });

  it("rejects modifying references on an existing ai_step node", () => {
    const existing = [makeAiNode("n1", { agentId: "agent-1" })];
    const next = [makeAiNode("n1", { agentId: "agent-2" })];
    const res = assertWorkflowNodeReferencesUnchanged(existing, next);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
  });

  it("rejects adding a new ai_step or filter node with non-empty references", () => {
    const resAi = assertWorkflowNodeReferencesUnchanged(
      [],
      [makeAiNode("n-new", { modelId: "m-1" })],
    );
    expect(resAi.ok).toBe(false);

    const resSkillMode = assertWorkflowNodeReferencesUnchanged(
      [],
      [makeAiNode("n-new", { skillMode: "all" })],
    );
    expect(resSkillMode.ok).toBe(false);

    const resFilter = assertWorkflowNodeReferencesUnchanged(
      [],
      [
        {
          id: "f1",
          type: "filter",
          name: "Filter",
          position: { x: 0, y: 0 },
          data: {
            kind: "filter",
            variableName: "f1",
            itemsTemplate: "{{items}}",
            evaluationMode: "llm",
            logic: "and",
            rules: [],
            modelId: "m-1",
          },
        },
      ],
    );
    expect(resFilter.ok).toBe(false);
  });

  it("rejects changing node type when references are present", () => {
    const existing = [makeAiNode("n1", { agentId: "agent-1" })];
    const next: WorkflowNode[] = [
      {
        id: "n1",
        type: "http_request",
        name: "HTTP",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request",
          variableName: "h1",
          method: "GET",
          url: "https://example.com",
          headers: [],
        },
      },
    ];
    const res = assertWorkflowNodeReferencesUnchanged(existing, next);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
  });

  it("rejects adding, modifying, or removing schedule triggers", () => {
    expect(
      assertWorkflowNodeReferencesUnchanged([], [makeScheduleNode("s1")]).ok,
    ).toBe(false);

    expect(
      assertWorkflowNodeReferencesUnchanged(
        [makeScheduleNode("s1", "0 9 * * *")],
        [makeScheduleNode("s1", "0 10 * * *")],
      ).ok,
    ).toBe(false);

    expect(
      assertWorkflowNodeReferencesUnchanged([makeScheduleNode("s1")], []).ok,
    ).toBe(false);
  });

  it("allows editing filter/if_condition rules when modelId is unchanged", () => {
    const existing: WorkflowNode[] = [
      {
        id: "f1",
        type: "filter",
        name: "Filter",
        position: { x: 0, y: 0 },
        data: {
          kind: "filter",
          variableName: "f1",
          itemsTemplate: "{{a}}",
          evaluationMode: "llm",
          logic: "and",
          rules: [],
          modelId: "m-1",
        },
      },
    ];
    const next: WorkflowNode[] = [
      {
        id: "f1",
        type: "filter",
        name: "Filter Renamed",
        position: { x: 10, y: 10 },
        data: {
          kind: "filter",
          variableName: "f1",
          itemsTemplate: "{{b}}",
          evaluationMode: "llm",
          logic: "or",
          rules: [],
          modelId: "m-1",
        },
      },
    ];
    expect(assertWorkflowNodeReferencesUnchanged(existing, next)).toEqual({
      ok: true,
      value: true,
    });
  });

  it("rejects changing modelId on an existing if_condition node", () => {
    const existing: WorkflowNode[] = [
      {
        id: "c1",
        type: "if_condition",
        name: "If",
        position: { x: 0, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "c1",
          evaluationMode: "llm",
          logic: "and",
          rules: [],
          modelId: "m-1",
        },
      },
    ];
    const next: WorkflowNode[] = [
      {
        id: "c1",
        type: "if_condition",
        name: "If",
        position: { x: 0, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "c1",
          evaluationMode: "llm",
          logic: "and",
          rules: [],
          modelId: "m-2",
        },
      },
    ];
    expect(assertWorkflowNodeReferencesUnchanged(existing, next).ok).toBe(
      false,
    );
  });

  it("allows editing existing non-reference nodes such as http_request", () => {
    const existing: WorkflowNode[] = [
      {
        id: "h1",
        type: "http_request",
        name: "HTTP",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request",
          variableName: "h1",
          method: "GET",
          url: "https://a.example",
          headers: [],
        },
      },
    ];
    const next: WorkflowNode[] = [
      {
        ...existing[0],
        data: {
          kind: "http_request",
          variableName: "h1",
          method: "POST",
          url: "https://b.example",
          headers: [],
        },
      },
    ];
    expect(assertWorkflowNodeReferencesUnchanged(existing, next)).toEqual({
      ok: true,
      value: true,
    });
  });

  it("handles undefined modelId/arrays on ai_step and type changes without references", () => {
    const existing: WorkflowNode[] = [
      {
        id: "n1",
        type: "ai_step",
        name: "AI",
        position: { x: 0, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "s1",
          prompt: "Hi",
          mcpServerIds: undefined as unknown as string[],
          toolIds: undefined as unknown as string[],
          requiresReview: false,
        },
      },
      {
        id: "h1",
        type: "http_request",
        name: "HTTP",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request",
          variableName: "h1",
          method: "GET",
          url: "https://a.example",
          headers: [],
        },
      },
      {
        id: "c1",
        type: "if_condition",
        name: "If",
        position: { x: 0, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "c1",
          evaluationMode: "deterministic",
          logic: "and",
          rules: [],
        },
      },
    ];
    const next: WorkflowNode[] = [
      {
        id: "n1",
        type: "manual_trigger",
        name: "Trigger",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "t1" },
      },
      {
        id: "h1",
        type: "http_request",
        name: "HTTP",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request",
          variableName: "h1",
          method: "GET",
          url: "https://a.example",
          headers: [],
        },
      },
      {
        id: "c1",
        type: "if_condition",
        name: "If",
        position: { x: 0, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "c1",
          evaluationMode: "deterministic",
          logic: "and",
          rules: [],
        },
      },
    ];

    expect(assertWorkflowNodeReferencesUnchanged(existing, next)).toEqual({
      ok: true,
      value: true,
    });
  });

  it("serializes ai_step nodes with undefined optional reference fields", () => {
    const existing = [
      makeAiNode("n1", {
        mcpServerIds: undefined as unknown as string[],
        toolIds: undefined as unknown as string[],
      }),
    ];
    const next = [
      makeAiNode("n1", {
        prompt: "Changed",
        mcpServerIds: undefined as unknown as string[],
        toolIds: undefined as unknown as string[],
      }),
    ];
    expect(assertWorkflowNodeReferencesUnchanged(existing, next)).toEqual({
      ok: true,
      value: true,
    });
  });

  it("rejects newly added ai_step with toolIds, knowledgeBaseIds, skillIds, or subagentIds", () => {
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [],
        [makeAiNode("n1", { toolIds: ["t1"] })],
      ).ok,
    ).toBe(false);
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [],
        [makeAiNode("n1", { mcpServerIds: ["s1"] })],
      ).ok,
    ).toBe(false);
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [],
        [makeAiNode("n1", { knowledgeBaseIds: ["kb1"] })],
      ).ok,
    ).toBe(false);
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [],
        [makeAiNode("n1", { skillIds: ["sk1"] })],
      ).ok,
    ).toBe(false);
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [],
        [makeAiNode("n1", { subagentIds: ["sub1"] })],
      ).ok,
    ).toBe(false);
  });

  it("rejects deleting an existing node with non-empty references but allows deleting plain nodes", () => {
    const withRef = assertWorkflowNodeReferencesUnchanged(
      [makeAiNode("n1", { agentId: "agent-1" })],
      [],
    );
    expect(withRef).toEqual({
      ok: false,
      error: {
        code: ERROR_CODE.FORBIDDEN,
        message: "Forbidden Fields: node references",
      },
    });

    const plain = assertWorkflowNodeReferencesUnchanged(
      [makeAiNode("n1")],
      [],
    );
    expect(plain).toEqual({ ok: true, value: true });
  });

  it("compares schedule_trigger fields deterministically regardless of key order", () => {
    const existing: WorkflowNode[] = [
      {
        id: "s1",
        type: "schedule_trigger",
        name: "Schedule",
        position: { x: 0, y: 0 },
        data: {
          kind: "schedule_trigger",
          variableName: "sched",
          cronExpression: "0 9 * * *",
          timezone: "UTC",
          enabled: true,
          samplePayload: undefined,
        },
      },
    ];
    const next: WorkflowNode[] = [
      {
        id: "s1",
        type: "schedule_trigger",
        name: "Schedule",
        position: { x: 10, y: 10 },
        data: {
          enabled: true,
          timezone: "UTC",
          cronExpression: "0 9 * * *",
          variableName: "sched",
          kind: "schedule_trigger",
          samplePayload: "",
        },
      },
    ];
    expect(assertWorkflowNodeReferencesUnchanged(existing, next)).toEqual({
      ok: true,
      value: true,
    });
  });

  it("rejects adding, modifying, or removing webhook_trigger nodes and allows unchanged ones", () => {
    const webhook: WorkflowNode = {
      id: "wh-1",
      type: "webhook_trigger",
      name: "Webhook",
      position: { x: 0, y: 0 },
      data: {
        kind: "webhook_trigger",
        variableName: "webhook",
        secretHeaderName: "X-Webhook-Secret",
        samplePayload: "{}",
      },
    };

    expect(assertWorkflowNodeReferencesUnchanged([], [webhook])).toEqual({
      ok: false,
      error: {
        code: ERROR_CODE.FORBIDDEN,
        message: "Forbidden Fields: webhook_trigger",
      },
    });
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [webhook],
        [
          {
            ...webhook,
            data: {
              ...(webhook.data as Extract<
                WorkflowNode["data"],
                { kind: "webhook_trigger" }
              >),
              secretHeaderName: "X-Other",
            },
          },
        ],
      ).ok,
    ).toBe(false);
    expect(assertWorkflowNodeReferencesUnchanged([webhook], []).ok).toBe(false);
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [
          {
            ...webhook,
            data: {
              kind: "webhook_trigger",
              variableName: "webhook",
              secretHeaderName: "",
              samplePayload: "",
            },
          },
        ],
        [
          {
            ...webhook,
            position: { x: 50, y: 50 },
            data: {
              kind: "webhook_trigger",
              variableName: "webhook",
            },
          },
        ],
      ),
    ).toEqual({ ok: true, value: true });
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [
          {
            ...webhook,
            data: {
              kind: "webhook_trigger",
              variableName: "webhook",
            },
          },
        ],
        [
          {
            ...webhook,
            position: { x: 50, y: 50 },
            data: {
              kind: "webhook_trigger",
              variableName: "webhook",
              secretHeaderName: "",
              samplePayload: "",
            },
          },
        ],
      ),
    ).toEqual({ ok: true, value: true });
  });

  it("locks http_request headers and URL against non-owner mutation/deletion while allowing masked round-trips", async () => {
    const { REDACTED_HEADER_VALUE } = await import(
      "@/config/workflow-redaction"
    );
    const existingHttp: WorkflowNode = {
      id: "http-1",
      type: "http_request",
      name: "API Call",
      position: { x: 0, y: 0 },
      data: {
        kind: "http_request",
        variableName: "api",
        method: "POST",
        url: "https://api.example.com/v1",
        headers: [{ key: "Authorization", value: "Bearer real-secret" }],
      },
    };

    // Valid masked round-trip succeeds (even if unrelated fields like name/position/method change)
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [existingHttp],
        [
          {
            ...existingHttp,
            name: "Renamed API Call",
            position: { x: 25, y: 25 },
            data: {
              ...(existingHttp.data as Extract<
                WorkflowNode["data"],
                { kind: "http_request" }
              >),
              headers: [{ key: "Authorization", value: REDACTED_HEADER_VALUE }],
            },
          },
        ],
      ),
    ).toEqual({ ok: true, value: true });

    // Reject raw/modified header value
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [existingHttp],
        [
          {
            ...existingHttp,
            data: {
              ...(existingHttp.data as Extract<
                WorkflowNode["data"],
                { kind: "http_request" }
              >),
              headers: [{ key: "Authorization", value: "Bearer guessed" }],
            },
          },
        ],
      ),
    ).toEqual({
      ok: false,
      error: {
        code: ERROR_CODE.FORBIDDEN,
        message: "Forbidden Fields: http_request headers",
      },
    });

    // Reject URL change when headers exist (prevents exfiltration to attacker host)
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [existingHttp],
        [
          {
            ...existingHttp,
            data: {
              ...(existingHttp.data as Extract<
                WorkflowNode["data"],
                { kind: "http_request" }
              >),
              url: "https://attacker.example.com",
              headers: [{ key: "Authorization", value: REDACTED_HEADER_VALUE }],
            },
          },
        ],
      ).ok,
    ).toBe(false);

    // Reject adding/removing/renaming header keys
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [existingHttp],
        [
          {
            ...existingHttp,
            data: {
              ...(existingHttp.data as Extract<
                WorkflowNode["data"],
                { kind: "http_request" }
              >),
              headers: [{ key: "X-Other", value: REDACTED_HEADER_VALUE }],
            },
          },
        ],
      ).ok,
    ).toBe(false);
    expect(
      assertWorkflowNodeReferencesUnchanged(
        [existingHttp],
        [
          {
            ...existingHttp,
            data: {
              ...(existingHttp.data as Extract<
                WorkflowNode["data"],
                { kind: "http_request" }
              >),
              headers: [],
            },
          },
        ],
      ).ok,
    ).toBe(false);

    // Reject adding a new http_request with headers
    expect(assertWorkflowNodeReferencesUnchanged([], [existingHttp])).toEqual({
      ok: false,
      error: {
        code: ERROR_CODE.FORBIDDEN,
        message: "Forbidden Fields: http_request headers",
      },
    });

    // Reject deleting an http_request with headers
    expect(assertWorkflowNodeReferencesUnchanged([existingHttp], [])).toEqual({
      ok: false,
      error: {
        code: ERROR_CODE.FORBIDDEN,
        message: "Forbidden Fields: http_request headers",
      },
    });

    // Allow deleting an http_request with no headers
    const plainHttp: WorkflowNode = {
      ...existingHttp,
      data: {
        ...(existingHttp.data as Extract<
          WorkflowNode["data"],
          { kind: "http_request" }
        >),
        headers: [],
      },
    };
    expect(assertWorkflowNodeReferencesUnchanged([plainHttp], [])).toEqual({
      ok: true,
      value: true,
    });

    // Compares unchanged manual_trigger nodes cleanly (default branch)
    const trigger: WorkflowNode = {
      id: "t-1",
      type: "manual_trigger",
      name: "Start",
      position: { x: 0, y: 0 },
      data: { kind: "manual_trigger", variableName: "trigger" },
    };
    expect(assertWorkflowNodeReferencesUnchanged([trigger], [trigger])).toEqual(
      { ok: true, value: true },
    );
  });
});
