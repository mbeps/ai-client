import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";
import { executeAiStepNode } from "@/lib/workflows/execute-ai-step-node";
import type { AiStepNodeData, WorkflowCanvasConfig } from "@/types/workflows/workflow";

const mockGenerateText = vi.fn();
const mockHandleStepArtifactOutput = vi.fn();
const mockExpandUiTemplateSnapshots = vi.fn();
const mockDbUpdateSetWhere = vi.fn(() =>
  Object.assign(Promise.resolve(undefined), {
    returning: vi.fn().mockResolvedValue([{ id: "run-1" }]),
  }),
);
const mockDbUpdateSet = vi.fn(() => ({ where: mockDbUpdateSetWhere }));
const mockDbUpdate = vi.fn(() => ({ set: mockDbUpdateSet }));

vi.mock("ai", () => ({
  generateText: (...args: unknown[]) => mockGenerateText(...args),
  isStepCount: vi.fn(() => ({ type: "stepCount" })),
  tool: (def: unknown) => def,
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    update: (...args: unknown[]) => mockDbUpdate(...args),
  },
}));

vi.mock("@/lib/workflows/step-artifact-output", () => ({
  handleStepArtifactOutput: (...args: unknown[]) =>
    mockHandleStepArtifactOutput(...args),
}));

vi.mock("@/lib/chat/expand-ui-template-snapshots", () => ({
  expandUiTemplateSnapshots: (...args: unknown[]) =>
    mockExpandUiTemplateSnapshots(...args),
}));

const baseProvider = {
  modelId: "gpt-4o",
  sdkProvider: { chat: (id: string) => ({ modelId: id }) },
  modelRow: { capTools: true, capVision: true, contextWindow: 128000 },
} as any;

const baseNodeData: AiStepNodeData = {
  kind: "ai_step",
  variableName: "step1",
  prompt: "Summarize {{webhook.body.text}}",
  mcpServerIds: [],
  toolIds: [],
  requiresReview: false,
};

const defaultCanvas: WorkflowCanvasConfig = {
  enabled: true,
  allowedTypes: ["markdown", "spreadsheet", "html", "mermaid"],
  defaultType: "any",
};

describe("executeAiStepNode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHandleStepArtifactOutput.mockResolvedValue({
      success: true,
      stepArtifact: null,
      currentOutputAttachmentIds: [],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
    });
  });

  it("compiles prompt templates and executes generateText with canvas disabled stripping manage_artifact", async () => {
    mockGenerateText.mockResolvedValueOnce({
      text: "Done summarizing",
      steps: [],
    });

    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Summarize",
      stepIndex: 0,
      userId: "user-1",
      data: { ...baseNodeData, canvasMode: "disabled" },
      workflow: {
        globalContext: "Global ctx",
        tools: ["Internal:tool:manage_artifact"],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: { webhook: { body: { text: "Quarterly numbers" } } },
      resolvedProvider: baseProvider,
      allServers: [{ id: "ops-1", name: "OpsServer" }],
      runMcpTools: {
        manage_artifact: { execute: vi.fn() },
        search_web: { execute: vi.fn() },
      },
      runToolSourceMap: {
        manage_artifact: "Internal",
        search_web: "Internal",
      },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });

    expect(res.status).toBe("completed");
    expect(res.summary).toBe("Done summarizing");
    const callArgs = mockGenerateText.mock.calls[0][0];
    expect(callArgs.instructions).toContain("Summarize Quarterly numbers");
    expect(callArgs.tools?.manage_artifact).toBeUndefined();
  });

  it("enforces specific canvas format when node canvasMode is markdown", async () => {
    const rawManage = vi.fn().mockResolvedValue({
      success: true,
      artifact: { id: "a1", type: "markdown", title: "Report", content: "# Hi" },
    });
    mockGenerateText.mockImplementationOnce(async (opts: any) => {
      const out = await opts.tools.manage_artifact.execute({
        type: "spreadsheet",
        title: "Report",
        content: "# Hi",
      });
      return {
        text: "Created markdown report",
        steps: [
          {
            toolCalls: [{ toolCallId: "tc-1", toolName: "manage_artifact", input: {} }],
            toolResults: [{ toolCallId: "tc-1", toolName: "manage_artifact", result: out }],
          },
        ],
      };
    });

    await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Report",
      stepIndex: 0,
      userId: "user-1",
      data: { ...baseNodeData, canvasMode: "markdown" },
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [{ id: "ops-1", name: "OpsServer" }],
      runMcpTools: {
        manage_artifact: { execute: rawManage, inputSchema: {} },
      },
      runToolSourceMap: { manage_artifact: "Internal" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });

    expect(rawManage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "markdown" }),
      undefined,
    );
    const callArgs = mockGenerateText.mock.calls[0][0];
    expect(callArgs.instructions).toContain('type="markdown"');
  });

  it("intercepts gated tools in ask mode via AI SDK 7 toolApproval and resumes with buildApprovalResumeMessages", async () => {
    const deleteToolExec = vi.fn().mockResolvedValue({ deleted: true });
    const searchToolExec = vi.fn().mockResolvedValue({ hits: [] });

    mockGenerateText.mockResolvedValueOnce({
      text: "Paused",
      steps: [],
      responseMessages: [
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: "tc-search",
              toolName: "search_web",
              input: { q: "status" },
            },
          ],
        },
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: "tc-search",
              toolName: "search_web",
              output: { type: "json", value: { hits: [] } },
            },
          ],
        },
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: "tc-del",
              toolName: "dangerous_delete",
              input: { target: "prod" },
            },
            {
              type: "tool-approval-request",
              approvalId: "ap-del-1",
              toolCallId: "tc-del",
              signature: "sig-del-1",
            },
          ],
        },
      ],
    });

    const firstPass = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Cleanup",
      stepIndex: 0,
      userId: "user-1",
      data: { ...baseNodeData, toolApprovalMode: "ask" },
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: ["search_web"],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [{ id: "ops-1", name: "OpsServer" }],
      runMcpTools: {
        dangerous_delete: { execute: deleteToolExec },
        search_web: { execute: searchToolExec },
      },
      runToolSourceMap: {
        dangerous_delete: "OpsServer",
        search_web: "Internal",
      },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });

    expect(firstPass.status).toBe("awaiting_tool_approval");
    expect(deleteToolExec).not.toHaveBeenCalled();
    expect(mockGenerateText).toHaveBeenCalledWith(
      expect.objectContaining({
        toolApproval: {
          dangerous_delete: "user-approval",
          search_web: "not-applicable",
        },
        experimental_toolApprovalSecret: expect.any(String),
      }),
    );
    if (firstPass.status !== "awaiting_tool_approval") {
      throw new Error("Expected awaiting_tool_approval");
    }
    expect(firstPass.pendingApprovals).toHaveLength(1);
    expect(firstPass.pendingApprovals[0].toolName).toBe("dangerous_delete");
    expect(firstPass.pendingApprovals[0].signature).toBe("sig-del-1");
    // Multi-step responseMessages (step 1 search_web + tool result) must be preserved
    expect(firstPass.approvalMessages?.length).toBeGreaterThanOrEqual(3);

    // Resume with approval
    mockGenerateText.mockResolvedValueOnce({
      text: "Completed after approval",
      steps: [],
      responseMessages: [],
    });

    const resumed = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Cleanup",
      stepIndex: 0,
      userId: "user-1",
      data: { ...baseNodeData, toolApprovalMode: "ask" },
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: ["search_web"],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [{ id: "ops-1", name: "OpsServer" }],
      runMcpTools: {
        dangerous_delete: { execute: deleteToolExec },
        search_web: { execute: searchToolExec },
      },
      runToolSourceMap: {
        dangerous_delete: "OpsServer",
        search_web: "Internal",
      },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
      approvalResume: {
        messages: firstPass.approvalMessages ?? [],
        pendingApprovals: firstPass.pendingApprovals,
        decisions: [
          {
            approvalId: firstPass.pendingApprovals[0].approvalId,
            approved: true,
          },
        ],
      },
    });

    expect(mockGenerateText).toHaveBeenLastCalledWith(
      expect.objectContaining({
        messages: expect.arrayContaining([
          expect.objectContaining({
            role: "tool",
            content: [
              expect.objectContaining({
                type: "tool-approval-response",
                approvalId: "ap-del-1",
                approved: true,
              }),
            ],
          }),
        ]),
      }),
    );
    expect(resumed.status).toBe("completed");
  });

  it("handles denied resumed tool decisions without executing tool", async () => {
    const deleteToolExec = vi.fn();
    mockGenerateText.mockResolvedValueOnce({
      text: "Skipped denied tool",
      steps: [],
    });

    const resumed = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Cleanup",
      stepIndex: 0,
      userId: "user-1",
      data: { ...baseNodeData, toolApprovalMode: "ask" },
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "ask",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [{ id: "ops-1", name: "OpsServer" }],
      runMcpTools: { dangerous_delete: { execute: deleteToolExec } },
      runToolSourceMap: { dangerous_delete: "OpsServer" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
      resumedToolDecisions: [
        {
          approval: {
            approvalId: "app-1",
            toolCallId: "tc-1",
            toolName: "dangerous_delete",
            args: {},
            signature: "sig-1",
          },
          approved: false,
        },
      ],
    });

    expect(deleteToolExec).not.toHaveBeenCalled();
    expect(resumed.status).toBe("completed");
  });

  it("fails closed when handleStepArtifactOutput reports unpersisted spreadsheet mutation", async () => {
    mockGenerateText.mockResolvedValueOnce({ text: "Mutated", steps: [] });
    mockHandleStepArtifactOutput.mockResolvedValueOnce({
      success: false,
      stepArtifact: null,
      currentOutputAttachmentIds: [],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
    });

    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Mutate Sheet",
      stepIndex: 0,
      userId: "user-1",
      data: baseNodeData,
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [{ id: "ops-1", name: "OpsServer" }],
      runMcpTools: {},
      runToolSourceMap: {},
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });

    expect(res.status).toBe("failed");
  });

  it("handles capability errors (ToolsNotSupportedError, VisionNotSupportedError) and emit errors", async () => {
    const emit = vi.fn();
    const resTools = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "NoTools",
      stepIndex: 0,
      userId: "user-1",
      data: baseNodeData,
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: {
        ...baseProvider,
        modelRow: { capTools: false, capVision: true },
      },
      allServers: [],
      runMcpTools: { search_web: { execute: vi.fn() } },
      runToolSourceMap: { search_web: "Internal" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });
    expect(resTools.status).toBe("failed");
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "error", code: "TOOLS_NOT_SUPPORTED" }),
    );

    mockGenerateText.mockRejectedValueOnce(new VisionNotSupportedError());
    const resVision = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "NoVision",
      stepIndex: 0,
      userId: "user-1",
      data: baseNodeData,
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [{ id: "ops-1", name: "OpsServer" }],
      runMcpTools: {},
      runToolSourceMap: {},
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });
    expect(resVision.status).toBe("failed");
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "error", code: "VISION_NOT_SUPPORTED" }),
    );
    expect(ToolsNotSupportedError).toBeDefined();
  });

  it("handles fallback turn outputs, tool args path, primitive outputs, and empty resumed tools", async () => {
    const emit = vi.fn();
    mockGenerateText.mockResolvedValueOnce({
      text: "",
      steps: [
        {
          toolCalls: [
            { toolCallId: "tc-w", toolName: "write_cell", args: { file_path: "/tmp/via-args.xlsx" } },
            { toolCallId: "tc-art", toolName: "manage_artifact", input: {} },
          ],
          toolResults: [
            { toolCallId: "tc-w", toolName: "write_cell", output: "ok" },
            {
              toolCallId: "tc-art",
              toolName: "manage_artifact",
              output: { type: "markdown", title: "Out", content: "# Doc" },
            },
          ],
        },
      ],
      responseMessages: [
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: "tc-w",
              toolName: "write_cell",
              input: { file_path: "/tmp/via-args.xlsx" },
            },
            {
              type: "tool-approval-request",
              approvalId: "ap-w",
              toolCallId: "tc-w",
              signature: "sig-w",
            },
          ],
        },
      ],
    });

    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "FallbackTurn",
      stepIndex: 0,
      userId: "user-1",
      data: { ...baseNodeData, toolApprovalMode: "ask" },
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [],
      runMcpTools: {
        write_cell: { execute: vi.fn() },
        manage_artifact: { execute: vi.fn() },
        non_exec_tool: { description: "no exec" },
      },
      runToolSourceMap: { write_cell: "Internal", manage_artifact: "Internal" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });
    expect(res.status).toBe("awaiting_tool_approval");

    // Steps undefined + empty text + resumed tool missing from rawTools and undefined args
    mockGenerateText.mockResolvedValueOnce({ text: "", steps: undefined });
    const res2 = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "MissingToolResume",
      stepIndex: 0,
      userId: "user-1",
      data: baseNodeData,
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [],
      runMcpTools: {},
      runToolSourceMap: {},
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
      approvalResume: {
        messages: [{ role: "user", content: "Please execute the task." }],
        pendingApprovals: [
          {
            approvalId: "ap-missing",
            toolCallId: "tc-missing",
            toolName: "gone_tool",
            serverName: "GoneServer",
            args: undefined,
            signature: "sig",
          },
        ],
        decisions: [{ approvalId: "ap-missing", approved: true }],
      },
    });
    expect(res2.status).toBe("completed");
    if (res2.status === "completed") {
      expect(res2.summary).toBe("Step completed.");
    }
  });

  it("injects activeArtifact into system prompt and preserves artifact id when sharedCanvas is enabled", async () => {
    const existingArtifact = {
      id: "shared-art-1",
      type: "spreadsheet" as const,
      title: "Car Specs",
      content: JSON.stringify({
        sheets: [{ name: "Specs", data: [["Brand", "Model"], ["Lexus", "IS 300h"]] }],
      }),
    };
    const newArtifact = {
      id: "newly-generated-id",
      type: "spreadsheet" as const,
      title: "Car Specs",
      content: JSON.stringify({
        sheets: [
          {
            name: "Specs",
            data: [
              ["Brand", "Model"],
              ["Lexus", "IS 300h"],
              ["BMW", "320d"],
            ],
          },
        ],
      }),
    };

    mockGenerateText.mockResolvedValueOnce({
      text: "Added BMW row",
      steps: [],
    });
    mockHandleStepArtifactOutput.mockResolvedValueOnce({
      success: true,
      stepArtifact: newArtifact,
      currentOutputAttachmentIds: [],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
    });

    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-2",
      nodeName: "BMW",
      stepIndex: 1,
      userId: "user-1",
      data: baseNodeData,
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { ...defaultCanvas, sharedCanvas: true },
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [],
      runMcpTools: { manage_artifact: { execute: vi.fn() } },
      runToolSourceMap: { manage_artifact: "Internal" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: existingArtifact,
      dryRun: false,
      emit: vi.fn(),
    } as any);

    const callArgs = mockGenerateText.mock.calls[0][0];
    expect(callArgs.instructions).toContain("## Active Shared Canvas");
    expect(callArgs.instructions).toContain("Lexus");
    expect(res.status).toBe("completed");
    if (res.status === "completed") {
      expect(res.artifact?.id).toBe("shared-art-1");
    }
  });

  it("does not inject activeArtifact or preserve id when sharedCanvas is false", async () => {
    const existingArtifact = {
      id: "shared-art-1",
      type: "markdown" as const,
      title: "Draft 1",
      content: "Step 1",
    };
    const newArtifact = {
      id: "fresh-art-2",
      type: "markdown" as const,
      title: "Draft 2",
      content: "Step 2",
    };

    mockGenerateText.mockResolvedValueOnce({
      text: "Done",
      steps: [],
    });
    mockHandleStepArtifactOutput.mockResolvedValueOnce({
      success: true,
      stepArtifact: newArtifact,
      currentOutputAttachmentIds: [],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
    });

    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-2",
      nodeName: "Step 2",
      stepIndex: 1,
      userId: "user-1",
      data: baseNodeData,
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { ...defaultCanvas, sharedCanvas: false },
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [],
      runMcpTools: { manage_artifact: { execute: vi.fn() } },
      runToolSourceMap: { manage_artifact: "Internal" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: existingArtifact,
      dryRun: false,
      emit: vi.fn(),
    } as any);

    const callArgs = mockGenerateText.mock.calls[0][0];
    expect(callArgs.instructions).not.toContain("## Active Shared Canvas");
    expect(res.status).toBe("completed");
    if (res.status === "completed") {
      expect(res.artifact?.id).toBe("fresh-art-2");
    }
  });

  it("forwards agentPersonaPrompt and effectiveTools to prompt builder and tool filter", async () => {
    mockGenerateText.mockResolvedValueOnce({
      text: "Audited",
      steps: [],
    });

    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-3",
      nodeName: "Audit",
      stepIndex: 0,
      userId: "user-1",
      data: { ...baseNodeData, mcpServerIds: ["srv-1"], toolIds: [] },
      workflow: {
        globalContext: null,
        tools: ["Internal:tool:search_web"],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: { webhook: { body: { text: "SELECT 1" } } },
      resolvedProvider: baseProvider,
      allServers: [{ id: "srv-1", name: "PostgresMCP" }],
      runMcpTools: {
        run_query: { execute: vi.fn() },
        search_web: { execute: vi.fn() },
      },
      runToolSourceMap: {
        run_query: "PostgresMCP",
        search_web: "Internal",
      },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
      agentPersonaPrompt: "You are a strict SQL auditor.",
      effectiveTools: ["srv-1:tool:run_query"],
    });

    expect(res.status).toBe("completed");
    const callArgs = mockGenerateText.mock.calls[0][0];
    expect(callArgs.instructions).toContain(
      "Agent Persona:\nYou are a strict SQL auditor.",
    );
    expect(callArgs.tools.run_query).toBeDefined();
    expect(callArgs.tools.search_web).toBeUndefined();
  });

  it("preserves Round 1 auto-approved tool outputs on approvalResume and injects denial policy", async () => {
    const emit = vi.fn();
    mockGenerateText.mockResolvedValueOnce({
      text: "Resumed and completed",
      steps: [
        {
          toolCalls: [
            { toolCallId: "tc-r2", toolName: "search_web", input: { q: "b" } },
          ],
          toolResults: [
            { toolCallId: "tc-r2", toolName: "search_web", output: { hits: 1 } },
          ],
        },
      ],
    });

    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Step",
      stepIndex: 0,
      userId: "user-1",
      data: baseNodeData,
      workflow: {
        globalContext: null,
        tools: ["Internal:tool:search_web"],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [],
      runMcpTools: { search_web: { execute: vi.fn() } },
      runToolSourceMap: { search_web: "Internal" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
      approvalResume: {
        messages: [
          { role: "user", content: "Please execute the task." },
          {
            role: "assistant",
            content: [
              {
                type: "tool-call",
                toolCallId: "tc-r1",
                toolName: "search_web",
                input: { q: "a" },
              },
            ],
          },
          {
            role: "tool",
            content: [
              {
                type: "tool-result",
                toolCallId: "tc-r1",
                toolName: "search_web",
                output: { type: "json", value: { hits: 3 } },
              },
            ],
          },
        ],
        pendingApprovals: [
          {
            approvalId: "ap-1",
            toolCallId: "tc-gated",
            toolName: "delete_file",
            args: {},
            signature: "sig-1",
          },
        ],
        decisions: [{ approvalId: "ap-1", approved: false }],
      },
    });

    expect(res.status).toBe("completed");
    if (res.status === "completed") {
      expect(res.toolCalls).toHaveLength(2);
      expect(res.toolCalls[0]).toMatchObject({
        toolCallId: "tc-r1",
        result: { hits: 3 },
      });
      expect(res.toolCalls[1]).toMatchObject({
        toolCallId: "tc-r2",
        result: { hits: 1 },
      });
    }
    const callArgs = mockGenerateText.mock.calls[0][0];
    expect(callArgs.instructions).toContain("Tool Approval Policy");
  });

  it("reuses prebuilt fileContext when activeWorkbookFilePath is null", async () => {
    mockGenerateText.mockResolvedValueOnce({ text: "Done", steps: [] });
    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Prebuilt",
      stepIndex: 0,
      userId: "user-1",
      data: baseNodeData,
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: defaultCanvas,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [],
      runMcpTools: {},
      runToolSourceMap: {},
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
      fileContext: "Prebuilt file context",
    });
    expect(res.status).toBe("completed");
  });

  it("expands uiSnapshots for $use fences when interactive UI is enabled and preserves separate artifact IDs across incompatible sharedCanvas types", async () => {
    mockExpandUiTemplateSnapshots.mockResolvedValueOnce({
      h1: '{"root":"a","elements":{}}',
    });
    mockHandleStepArtifactOutput.mockResolvedValueOnce({
      success: true,
      stepArtifact: {
        id: "new-ui-id",
        type: "ui",
        title: "Dashboard",
        content: '{"root":"a","elements":{}}',
      },
      currentOutputAttachmentIds: [],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
    });
    mockGenerateText.mockResolvedValueOnce({
      text: '```spec\n{"$use":"kpi-card","state":{"v":10}}\n```',
      steps: [],
    });

    const res = await executeAiStepNode({
      runId: "run-1",
      nodeId: "node-ui",
      nodeName: "Build UI",
      stepIndex: 1,
      userId: "user-1",
      configOwnerId: "owner-1",
      data: { ...baseNodeData, canvasMode: "ui" },
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: {
          enabled: true,
          allowedTypes: ["spreadsheet", "ui"],
          sharedCanvas: true,
        },
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [],
      runMcpTools: { manage_artifact: { execute: vi.fn() } },
      runToolSourceMap: { manage_artifact: "Internal" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: {
        id: "ss-id",
        type: "spreadsheet",
        title: "Sheet",
        content: "{}",
      },
      dryRun: false,
      emit: vi.fn(),
    });

    expect(mockExpandUiTemplateSnapshots).toHaveBeenCalledWith(
      "owner-1",
      expect.stringContaining("$use"),
    );
    expect(res.status).toBe("completed");
    if (res.status === "completed") {
      expect(res.artifact?.id).toBe("new-ui-id");
      expect(res.uiSnapshots).toEqual({ h1: '{"root":"a","elements":{}}' });
    }

    // Falls back to acting userId when configOwnerId is omitted
    mockExpandUiTemplateSnapshots.mockClear();
    mockGenerateText.mockResolvedValueOnce({
      text: "```json\n{\"$use\":\"h1\"}\n```",
      steps: [],
    });
    await executeAiStepNode({
      runId: "run-2",
      nodeId: "node-ui",
      nodeName: "Build UI",
      stepIndex: 1,
      userId: "user-1",
      data: { ...baseNodeData, canvasMode: "ui" },
      workflow: {
        globalContext: null,
        tools: [],
        requiresFileUpload: false,
        canvasConfig: {
          enabled: true,
          allowedTypes: ["ui"],
          sharedCanvas: true,
        },
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      context: {},
      resolvedProvider: baseProvider,
      allServers: [],
      runMcpTools: { manage_artifact: { execute: vi.fn() } },
      runToolSourceMap: { manage_artifact: "Internal" },
      kbContext: "",
      skillCatalog: [],
      preloadedSkills: [],
      linkedSubagents: [],
      currentAttachmentRows: [],
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(mockExpandUiTemplateSnapshots).toHaveBeenCalledWith(
      "user-1",
      expect.stringContaining("$use"),
    );
  });
});
