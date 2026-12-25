import { describe, expect, it } from "vitest";
import {
  DATA_TRANSFER_FORMAT,
  dataExportPayloadSchema,
  exportDataInputSchema,
  importDataInputSchema,
} from "@/schemas/data-transfer/data-transfer";

describe("schemas/data-transfer/data-transfer", () => {
  const now = new Date().toISOString();

  it("accepts a valid partial v1 payload", () => {
    const parsed = dataExportPayloadSchema.safeParse({
      format: DATA_TRANSFER_FORMAT,
      version: "1",
      exportedAt: now,
      agents: [
        {
          id: "a1",
          name: "Agent",
          modelRef: { providerName: "OpenAI", modelId: "gpt-4o" },
          guardrails: {
            maxSteps: 10,
            scratchpadAccess: "read_write",
            isolateTools: true,
          },
        },
      ],
      prompts: [
        {
          title: "Sum",
          shortcut: "sum_v1.test-ok",
          content: "Summarize",
        },
      ],
      uiTemplates: [
        {
          name: "valid-template",
          description: "Valid template",
          spec: '{"type":"Card"}',
        },
      ],
      chats: [
        {
          id: "c1",
          title: "Hello",
          messages: [
            { id: "m1", role: "user", content: "Hi", createdAt: now },
          ],
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects wrong format or version", () => {
    expect(
      dataExportPayloadSchema.safeParse({
        format: "legacy",
        version: "1",
        exportedAt: now,
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "2",
        exportedAt: now,
      }).success,
    ).toBe(false);
  });

  it("rejects invalid MCP server URLs, credential URLs, and oversized provider arrays", () => {
    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        mcpServers: [{ name: "Bad", url: "ftp://example.com" }],
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        mcpServers: [{ name: "Cred", url: "https://user:pass@example.com/mcp" }],
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        mcpServers: [{ name: "Key", url: "https://example.com/mcp?api_key=abc" }],
      }).success,
    ).toBe(false);

    const tooManyProviders = Array.from({ length: 101 }, (_, i) => ({
      name: `P${i}`,
      baseUrl: "https://example.com/v1",
      requiresKey: false,
      models: [],
    }));
    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        providers: tooManyProviders,
      }).success,
    ).toBe(false);
  });

  it("enforces canonical schema bounds for prompts, skills, uiTemplates, settings, agents, and workflows", () => {
    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        prompts: [{ title: "Bad", shortcut: "/bad shortcut", content: "Hi" }],
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        skills: [
          {
            name: "my-skill",
            displayName: "Skill",
            description: "Desc",
            content: "Body",
            files: [
              { path: "references/a.md", content: "1" },
              { path: "References/a.md", content: "2" },
            ],
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        uiTemplates: [
          { name: "Invalid Name", description: "Desc", spec: "{}" },
        ],
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        uiTemplates: [
          { name: "bad-json", description: "Desc", spec: "not-json" },
        ],
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        settings: { globalSystemPrompt: "x".repeat(5001) },
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        agents: [
          {
            name: "Over",
            guardrails: {
              maxSteps: 31,
              scratchpadAccess: "read_write",
              isolateTools: true,
            },
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      dataExportPayloadSchema.safeParse({
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        workflows: [
          {
            name: "Mismatch",
            nodes: [
              {
                id: "n1",
                type: "manual_trigger",
                name: "Start",
                position: { x: 0, y: 0 },
                data: { kind: "loop", variableName: "v1", mode: "count" },
              },
            ],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("requires at least one section in exportDataInputSchema", () => {
    expect(exportDataInputSchema.safeParse({ sections: [] }).success).toBe(
      false,
    );
    expect(
      exportDataInputSchema.safeParse({ sections: ["chats"] }).success,
    ).toBe(true);
  });

  it("defaults importDataInputSchema conflictStrategy to skip", () => {
    const parsed = importDataInputSchema.parse({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
      },
    });
    expect(parsed.conflictStrategy).toBe("skip");
  });

  it("allows modelRef on ai_step, if_condition, and filter nodes and rejects it on other node kinds", () => {
    const modelRef = { providerName: "OpenAI", modelId: "gpt-4o" };
    const valid = dataExportPayloadSchema.safeParse({
      format: DATA_TRANSFER_FORMAT,
      version: "1",
      exportedAt: now,
      workflows: [
        {
          name: "With Model Refs",
          nodes: [
            {
              id: "n1",
              type: "ai_step",
              name: "Step",
              position: { x: 0, y: 0 },
              data: {
                kind: "ai_step",
                variableName: "s1",
                prompt: "Run",
                mcpServerIds: [],
                toolIds: [],
                requiresReview: false,
                modelRef,
              },
            },
            {
              id: "n2",
              type: "if_condition",
              name: "Cond",
              position: { x: 1, y: 0 },
              data: {
                kind: "if_condition",
                variableName: "c1",
                evaluationMode: "llm",
                logic: "and",
                rules: [],
                modelRef,
              },
            },
            {
              id: "n3",
              type: "filter",
              name: "Filter",
              position: { x: 2, y: 0 },
              data: {
                kind: "filter",
                variableName: "f1",
                itemsTemplate: "{{items}}",
                evaluationMode: "llm",
                logic: "and",
                rules: [],
                modelRef,
              },
            },
          ],
        },
      ],
    });
    expect(valid.success).toBe(true);

    const invalid = dataExportPayloadSchema.safeParse({
      format: DATA_TRANSFER_FORMAT,
      version: "1",
      exportedAt: now,
      workflows: [
        {
          name: "Bad Model Ref",
          nodes: [
            {
              id: "n1",
              type: "manual_trigger",
              name: "Start",
              position: { x: 0, y: 0 },
              data: {
                kind: "manual_trigger",
                variableName: "start",
                modelRef,
              },
            },
          ],
        },
      ],
    });
    expect(invalid.success).toBe(false);
  });
});
