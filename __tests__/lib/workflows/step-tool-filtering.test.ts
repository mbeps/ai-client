import { describe, expect, it, vi } from "vitest";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { registerKnowledgebaseTool } from "@/lib/chat/register-knowledgebase-tool";
import * as registerSkillToolModule from "@/lib/chat/register-skill-tool";
import * as subagentDispatchHelpers from "@/lib/subagents/subagent-dispatch-helpers";
import { buildStepSystemPrompt } from "@/lib/workflows/step-system-prompt";
import {
  assertStepModelCapabilities,
  filterStepTools,
  isStepInteractiveUiEnabled,
  resolveStepCanvasPolicy,
  resolveStepFileContext,
} from "@/lib/workflows/step-tool-filtering";

const mockResolveProvider = vi.hoisted(() => vi.fn());
const mockCreateSubagentDispatchTool = vi.hoisted(() =>
  vi.fn((opts: any) => ({ execute: vi.fn(), __opts: opts })),
);
vi.mock("@/lib/chat/resolve-provider", () => ({
  resolveProvider: (...args: unknown[]) => mockResolveProvider(...args),
}));
vi.mock("@/lib/subagents/create-subagent-dispatch-tool", () => ({
  createSubagentDispatchTool: (opts: any) => mockCreateSubagentDispatchTool(opts),
}));
vi.mock("@/lib/app-tools/register-manage-skill-tool", () => ({
  registerManageSkillTool: vi.fn((_uid: string, opts?: { deferLoading?: boolean }) => ({
    manage_skill: { execute: vi.fn(), deferLoading: opts?.deferLoading ?? true },
  })),
}));
vi.mock("@/lib/chat/register-knowledgebase-tool", () => ({
  registerKnowledgebaseTool: vi.fn(() => ({ search_knowledge_base: { execute: vi.fn() } })),
}));

vi.mock("@/lib/workflows/build-file-context", () => ({
  buildFileContext: vi.fn().mockResolvedValue({
    fileContext: "Loaded file ctx",
    attachmentRows: [],
  }),
}));

describe("step-tool-filtering", () => {
  it("filters tools by server and toolIds, prunes upload_file when workbook active, and enforces dryRun", async () => {
    const modelResolverSpy = vi.spyOn(
      subagentDispatchHelpers,
      "createSubagentModelResolver",
    );
    mockResolveProvider.mockResolvedValueOnce({
      modelId: "sub-model",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
    });
    const { filteredTools, toolSourceMap } = filterStepTools({
      step: {
        kind: "ai_step",
        variableName: "s1",
        prompt: "Do it",
        mcpServerIds: ["srv-1"],
        toolIds: [
          "srv-1:tool:read_sheet",
          "srv-1:tool:write_cell",
          "srv-1:tool:upload_file",
          INTERNAL_TOOL_IDS.MANAGE_SKILL,
          INTERNAL_TOOL_IDS.DELEGATE_TASK,
        ],
        requiresReview: false,
      },
      workflowRow: {
        tools: ["Internal:tool:manage_artifact"],
        requiresFileUpload: true,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"] },
      },
      allServers: [{ id: "srv-1", name: "ExcelMCP" }],
      runMcpTools: {
        read_sheet: { execute: vi.fn() },
        write_cell: { execute: vi.fn() },
        upload_file: { execute: vi.fn() },
        manage_artifact: { execute: vi.fn() },
        other_srv_tool: { execute: vi.fn() },
        search_knowledge_base: { execute: vi.fn() },
      },
      runToolSourceMap: {
        read_sheet: "ExcelMCP",
        write_cell: "ExcelMCP",
        upload_file: "ExcelMCP",
        manage_artifact: "Internal",
        other_srv_tool: "ForeignMCP",
        search_knowledge_base: "System",
      },
      userId: "u1",
      skillCatalog: [{ id: "sk-1", name: "skill-1", description: "desc" } as any],
      activeWorkbookFilePath: "/tmp/wb.xlsx",
      currentAttachmentRows: [{ id: "a1", name: "wb.xlsx", mimeType: "text/csv" } as any],
      dryRun: true,
      linkedSubagents: [
        {
          id: "sub-1",
          name: "Sub 1",
          description: "Helper",
          prompt: "Help",
          tools: [],
          knowledgebaseIds: ["kb-1"],
        } as any,
      ],
      resolvedProvider: {
        modelId: "gpt-4o",
        sdkProvider: { chat: (id: string) => ({ modelId: id }) },
        modelRow: { contextWindow: 128000 },
      } as any,
    });

    expect(filteredTools.read_sheet).toBeDefined();
    expect(filteredTools.write_cell).toBeUndefined();
    expect(filteredTools.upload_file).toBeUndefined();
    expect(filteredTools.other_srv_tool).toBeUndefined();
    expect(filteredTools.search_knowledge_base).toBeDefined();
    expect(filteredTools.delegate_task).toBeDefined();
    expect(modelResolverSpy).toHaveBeenCalledWith("u1");
    expect(toolSourceMap.read_sheet).toBe("ExcelMCP");

    // Exercise delegate_task factory callbacks
    const subOpts = (filteredTools.delegate_task as any).__opts;
    expect(await subOpts.resolveModelById("m1")).toEqual({ modelId: "sub-model" });
    mockResolveProvider.mockRejectedValueOnce(new Error("no model"));
    expect(await subOpts.resolveModelById("m-missing")).toBeUndefined();
    const isolated = subOpts.buildIsolatedTools({
      tools: [],
      knowledgebaseIds: ["kb-1"],
    });
    expect(isolated.write_cell).toBeUndefined();
    expect(isolated.search_knowledge_base).toBeUndefined();
    const kbTools = subOpts.buildKnowledgebaseTools(["kb-1"]);
    expect(kbTools.search_knowledge_base).toBeDefined();

    // Exercise delegate_task factory callbacks and remaining canvas policy / prompt branches
    const policyFallback = resolveStepCanvasPolicy(undefined, {
      enabled: true,
      allowedTypes: [],
      defaultType: "html",
    });
    expect(policyFallback.enforcedType).toBe("html");

    const disabledPolicy = resolveStepCanvasPolicy(undefined, {
      enabled: false,
      allowedTypes: ["markdown"],
    });
    expect(disabledPolicy.enabled).toBe(false);

    const prompt = buildStepSystemPrompt({
      compiledPrompt: "Run",
      nodeData: {
        kind: "ai_step",
        variableName: "s1",
        prompt: "Run",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: false,
      },
      workflowRow: {
        globalContext: null,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"], defaultType: "any" },
      },
      filteredTools,
      skillCatalog: [{ id: "sk-1", name: "sk", description: "d" } as any],
      preloadedSkills: [{ id: "sk-2", name: "sk2", displayName: "SK2", description: "d", content: "body", files: [] } as any],
      kbContext: "KB data",
      fileContext: "File data",
      dryRun: true,
      linkedSubagents: [{ id: "sub-1", name: "Sub 1", description: "Helper" } as any],
    });
    expect(prompt).toContain("DRY RUN");
    expect(prompt).toContain("KB data");
    expect(prompt).toContain("SK2");

    const untitledSharedPrompt = buildStepSystemPrompt({
      compiledPrompt: "Edit",
      nodeData: {
        kind: "ai_step",
        variableName: "s1",
        prompt: "Edit",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: false,
      },
      workflowRow: {
        globalContext: null,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"], sharedCanvas: true },
      },
      filteredTools,
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
      dryRun: false,
      activeArtifact: { id: "a1", type: "markdown", title: "", content: "hello" },
    });
    expect(untitledSharedPrompt).toContain('"Untitled Artifact"');
  });

  it("throws VisionNotSupportedError when image attachments exist on non-vision model", () => {
    expect(() =>
      assertStepModelCapabilities(
        {
          modelId: "text-only",
          sdkProvider: {} as any,
          modelRow: { capTools: true, capVision: false } as any,
        },
        {},
        [{ id: "img-1", name: "pic.png", mimeType: "image/png" } as any],
      ),
    ).toThrow(/vision/i);

    expect(() =>
      assertStepModelCapabilities(
        { modelId: "default-caps", sdkProvider: {} as any, modelRow: null as any },
        {},
        [{ id: "txt-1", name: "notes.txt", mimeType: "text/plain" } as any],
      ),
    ).not.toThrow();

    expect(() =>
      assertStepModelCapabilities(
        {
          modelId: "vision-ok",
          sdkProvider: {} as any,
          modelRow: { capTools: true, capVision: true } as any,
        },
        {},
        [
          { id: "img-1", name: "pic.png", mimeType: "image/png" } as any,
          { id: "txt-2", name: "data.csv", mimeType: "text/csv" } as any,
        ],
      ),
    ).not.toThrow();

    // Undefined workflow tools / step toolIds
    const fallbackTools = filterStepTools({
      step: {
        kind: "ai_step",
        variableName: "s2",
        prompt: "Go",
        mcpServerIds: [],
        toolIds: undefined as any,
        requiresReview: false,
      },
      workflowRow: {
        tools: undefined as any,
        requiresFileUpload: false,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"] },
      },
      allServers: [],
      runMcpTools: { delegate_check: { execute: vi.fn() } },
      runToolSourceMap: { delegate_check: "Internal" },
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      dryRun: false,
    });
    expect(fallbackTools.filteredTools.delegate_check).toBeDefined();

    // Missing modelRow contextWindow in subagent buildKnowledgebaseTools
    const subNoCtx = filterStepTools({
      step: {
        kind: "ai_step",
        variableName: "s3",
        prompt: "Go",
        mcpServerIds: [],
        toolIds: [INTERNAL_TOOL_IDS.DELEGATE_TASK],
        requiresReview: false,
      },
      workflowRow: {
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"] },
      },
      allServers: [],
      runMcpTools: {},
      runToolSourceMap: {},
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      dryRun: false,
      linkedSubagents: [
        { id: "sub-2", name: "Sub2", description: "D", prompt: "P", tools: [], knowledgebaseIds: ["kb-2"] } as any,
      ],
      resolvedProvider: {
        modelId: "gpt-4o",
        sdkProvider: { chat: (id: string) => ({ modelId: id }) },
        modelRow: {},
      } as any,
    });
    const kbNoCtx = (subNoCtx.filteredTools.delegate_task as any).__opts.buildKnowledgebaseTools(["kb-2"]);
    expect(kbNoCtx.search_knowledge_base).toBeDefined();
  });

  it("resolves step file context for active workbook or attachments", async () => {
    expect(await resolveStepFileContext("/tmp/wb.xlsx", [], "u1")).toContain(
      "/tmp/wb.xlsx",
    );
    expect(
      await resolveStepFileContext(null, [{ id: "a1" } as any], "u1"),
    ).toBe("Loaded file ctx");
    expect(await resolveStepFileContext(null, [], "u1")).toBe("");
  });

  it("registers delegate_task when step.subagentIds is configured even without explicit DELEGATE_TASK toolId", () => {
    const res = filterStepTools({
      step: {
        kind: "ai_step",
        variableName: "s4",
        prompt: "Delegate",
        mcpServerIds: [],
        toolIds: [],
        subagentIds: ["sub-1"],
        requiresReview: false,
      },
      workflowRow: {
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      allServers: [],
      runMcpTools: {},
      runToolSourceMap: {},
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      dryRun: false,
      linkedSubagents: [
        {
          id: "sub-1",
          name: "Sub1",
          description: "D",
          prompt: "P",
          tools: [],
          knowledgebaseIds: [],
        } as any,
      ],
      resolvedProvider: {
        modelId: "gpt-4o",
        sdkProvider: { chat: (id: string) => ({ modelId: id }) },
        modelRow: {},
      } as any,
    });
    expect(res.filteredTools.delegate_task).toBeDefined();
  });

  it("ignores defaultType in resolveStepCanvasPolicy when not included in allowedTypes", () => {
    const policy = resolveStepCanvasPolicy(undefined, {
      enabled: true,
      allowedTypes: ["markdown"],
      defaultType: "spreadsheet",
    });
    expect(policy.allowedTypes).toEqual(["markdown"]);
    expect(policy.enforcedType).toBeNull();

    const matchedPolicy = resolveStepCanvasPolicy(undefined, {
      enabled: true,
      allowedTypes: ["markdown", "spreadsheet"],
      defaultType: "spreadsheet",
    });
    expect(matchedPolicy.allowedTypes).toEqual(["markdown", "spreadsheet"]);
    expect(matchedPolicy.enforcedType).toBe("spreadsheet");
  });

  it("matches sanitised MCP tools via runToolServerIdMap, runToolRawNameMap, and indexOf(':tool:')", () => {
    const res = filterStepTools({
      step: {
        kind: "ai_step",
        variableName: "s5",
        prompt: "Run",
        mcpServerIds: ["srv-1"],
        toolIds: ["srv-1:tool:ns:create_issue"],
        requiresReview: false,
      },
      workflowRow: {
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      allServers: [{ id: "srv-1", name: "GitHub Server" }],
      runMcpTools: {
        github_ns_create_issue: { execute: vi.fn() },
        other_tool: { execute: vi.fn() },
      },
      runToolSourceMap: {
        github_ns_create_issue: "GitHub Server",
        other_tool: "GitHub Server",
      },
      runToolServerIdMap: {
        github_ns_create_issue: "srv-1",
        other_tool: "srv-1",
      },
      runToolRawNameMap: {
        github_ns_create_issue: "ns:create_issue",
        other_tool: "other_tool",
      },
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      dryRun: false,
    });

    expect(Object.keys(res.filteredTools)).toEqual(["github_ns_create_issue"]);
  });

  it("sets toolSourceMap.load_skill and manage_skill to Internal and passes agentId to registerSkillTool", () => {
    const res = filterStepTools({
      step: {
        kind: "ai_step",
        variableName: "s6",
        agentId: "agent-42",
        prompt: "Run",
        mcpServerIds: [],
        toolIds: [INTERNAL_TOOL_IDS.MANAGE_SKILL],
        requiresReview: false,
      },
      workflowRow: {
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      allServers: [],
      runMcpTools: {},
      runToolSourceMap: {},
      userId: "u1",
      skillCatalog: [{ id: "sk-1", name: "skill-1", description: "desc" } as any],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      dryRun: false,
    });

    expect(res.filteredTools.load_skill).toBeDefined();
    expect(res.filteredTools.manage_skill).toBeDefined();
    expect(res.toolSourceMap.load_skill).toBe("Internal");
    expect(res.toolSourceMap.manage_skill).toBe("Internal");

    // Malformed toolId without :tool: and matching via prefix === source
    const resMatch = filterStepTools({
      step: {
        kind: "ai_step",
        variableName: "s7",
        prompt: "Run",
        mcpServerIds: ["srv-1"],
        toolIds: ["bad-tool-id", "GitHub:tool:list_issues"],
        requiresReview: false,
      },
      workflowRow: {
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      allServers: [{ id: "srv-1", name: "GitHub" }],
      runMcpTools: { list_issues: { execute: vi.fn() } },
      runToolSourceMap: { list_issues: "GitHub" },
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      dryRun: false,
    });
    expect(Object.keys(resMatch.filteredTools)).toEqual(["list_issues"]);

    // Vision check with attachment having type: "image" and no mimeType
    expect(() =>
      assertStepModelCapabilities(
        {
          modelId: "no-vision",
          sdkProvider: { chat: (id: string) => ({ modelId: id }) },
          modelRow: { capTools: true, capVision: false },
        } as any,
        {},
        [{ id: "a-img", name: "photo", type: "image" } as any],
      ),
    ).toThrow();
  });

  it("supports 'ui' canvas policy and gates isStepInteractiveUiEnabled properly", () => {
    const uiPolicy = resolveStepCanvasPolicy("ui", {
      enabled: false,
      allowedTypes: [],
    });
    expect(uiPolicy).toEqual({
      enabled: true,
      enforcedType: "ui",
      allowedTypes: ["ui"],
    });

    const fallbackAll = resolveStepCanvasPolicy("inherit", {
      enabled: true,
      allowedTypes: [],
    });
    expect(fallbackAll.allowedTypes).toContain("ui");

    const baseStep = {
      kind: "ai_step" as const,
      variableName: "s1",
      prompt: "Build dashboard",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: false,
    };

    // Structured output always disables interactive UI even if canvasPolicy or toolIds enable it
    expect(
      isStepInteractiveUiEnabled(
        { ...baseStep, outputMode: "structured", toolIds: [INTERNAL_TOOL_IDS.INTERACTIVE_UI] },
        { tools: [INTERNAL_TOOL_IDS.INTERACTIVE_UI] },
        { enforcedType: "ui" },
      ),
    ).toBe(false);

    // Enforced UI canvas type enables interactive UI
    expect(
      isStepInteractiveUiEnabled(baseStep, { tools: [] }, { enforcedType: "ui" }),
    ).toBe(true);

    // Workflow-level or step-level interactive_ui toolId enables it
    expect(
      isStepInteractiveUiEnabled(
        baseStep,
        { tools: [INTERNAL_TOOL_IDS.INTERACTIVE_UI] },
        { enforcedType: null },
      ),
    ).toBe(true);
    expect(
      isStepInteractiveUiEnabled(
        { ...baseStep, toolIds: [INTERNAL_TOOL_IDS.INTERACTIVE_UI] },
        { tools: undefined },
        { enforcedType: null },
      ),
    ).toBe(true);

    // Otherwise false (also handles undefined step.toolIds)
    expect(
      isStepInteractiveUiEnabled(
        { ...baseStep, toolIds: undefined as unknown as string[] },
        { tools: [] },
        { enforcedType: "markdown" },
      ),
    ).toBe(false);
  });

  it("gates load_ui_template in filterStepTools by interactive UI enablement regardless of explicit toolIds", () => {
    const baseRunTools = {
      load_ui_template: { execute: vi.fn() },
      manage_artifact: { execute: vi.fn() },
    };
    const baseSourceMap = {
      load_ui_template: "Internal",
      manage_artifact: "Internal",
    };
    const baseStep = {
      kind: "ai_step" as const,
      variableName: "s1",
      prompt: "Build dashboard",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: false,
    };
    const baseWorkflow = {
      tools: [] as string[],
      requiresFileUpload: false,
      canvasConfig: { enabled: true, allowedTypes: ["markdown", "ui"] as const },
    };

    // 1. Explicit toolIds with interactive_ui must KEEP load_ui_template
    const withInteractiveTool = filterStepTools({
      step: {
        ...baseStep,
        outputMode: "text",
        toolIds: [INTERNAL_TOOL_IDS.INTERACTIVE_UI],
      },
      workflowRow: {
        ...baseWorkflow,
        canvasConfig: { ...baseWorkflow.canvasConfig, allowedTypes: ["markdown", "ui"] },
      },
      allServers: [],
      runMcpTools: baseRunTools,
      runToolSourceMap: baseSourceMap,
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
    });
    expect(withInteractiveTool.filteredTools.load_ui_template).toBeDefined();
    expect(withInteractiveTool.filteredTools.manage_artifact).toBeUndefined();
    expect(withInteractiveTool.toolSourceMap.load_ui_template).toBe("Internal");

    // 2. Enforced ui canvasMode with explicit manage_artifact toolId must KEEP load_ui_template
    const withCanvasUi = filterStepTools({
      step: {
        ...baseStep,
        outputMode: "canvas",
        canvasMode: "ui",
        toolIds: [INTERNAL_TOOL_IDS.MANAGE_ARTIFACT],
      },
      workflowRow: {
        ...baseWorkflow,
        canvasConfig: { ...baseWorkflow.canvasConfig, allowedTypes: ["markdown", "ui"] },
      },
      allServers: [],
      runMcpTools: baseRunTools,
      runToolSourceMap: baseSourceMap,
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
    });
    expect(withCanvasUi.filteredTools.load_ui_template).toBeDefined();
    expect(withCanvasUi.filteredTools.manage_artifact).toBeDefined();

    // 3. Non-UI step with empty allowedToolIds must NOT leak load_ui_template
    const nonUiEmptyTools = filterStepTools({
      step: {
        ...baseStep,
        outputMode: "canvas",
        canvasMode: "markdown",
      },
      workflowRow: {
        ...baseWorkflow,
        canvasConfig: { ...baseWorkflow.canvasConfig, allowedTypes: ["markdown", "ui"] },
      },
      allServers: [],
      runMcpTools: baseRunTools,
      runToolSourceMap: baseSourceMap,
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
    });
    expect(nonUiEmptyTools.filteredTools.load_ui_template).toBeUndefined();

    // 4. Structured output step must NOT receive load_ui_template or manage_artifact even with canvasMode: "ui"
    const structuredStep = filterStepTools({
      step: {
        ...baseStep,
        outputMode: "structured",
        canvasMode: "ui",
        toolIds: [],
      },
      workflowRow: {
        ...baseWorkflow,
        canvasConfig: { ...baseWorkflow.canvasConfig, allowedTypes: ["markdown", "ui"] },
      },
      allServers: [],
      runMcpTools: baseRunTools,
      runToolSourceMap: baseSourceMap,
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
    });
    expect(structuredStep.filteredTools.load_ui_template).toBeUndefined();
    expect(structuredStep.filteredTools.manage_artifact).toBeUndefined();
  });

  it("enforces user blocklists before isToolAllowed and strips approval-gated tools from ask-mode subagents", async () => {
    mockCreateSubagentDispatchTool.mockClear();

    const baseStep = {
      kind: "ai_step" as const,
      variableName: "s1",
      prompt: "Run",
      mcpServerIds: ["srv-1"],
      toolIds: [],
      subagentIds: ["agent-1"],
      toolApprovalMode: "ask" as const,
      requiresReview: false,
    };

    const res = filterStepTools({
      step: baseStep,
      workflowRow: {
        tools: [
          INTERNAL_TOOL_IDS.MANAGE_SKILL,
          INTERNAL_TOOL_IDS.DELEGATE_TASK,
          "srv-1:tool:auto_raw",
          "srv-1:tool:gated_raw",
        ],
        requiresFileUpload: false,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"] },
      },
      allServers: [{ id: "srv-1", name: "Srv1" }],
      runMcpTools: {
        search_knowledge_base: { execute: vi.fn() },
        blocked_mcp: { execute: vi.fn() },
        gated_mcp: { execute: vi.fn() },
        auto_mcp: { execute: vi.fn() },
        unlisted_srv_tool: { execute: vi.fn() },
      },
      runToolSourceMap: {
        search_knowledge_base: "System",
        blocked_mcp: "Srv1",
        gated_mcp: "Srv1",
        auto_mcp: "Srv1",
        unlisted_srv_tool: "UnknownSrv",
      },
      runToolServerIdMap: {
        blocked_mcp: "srv-1",
        gated_mcp: "srv-1",
        auto_mcp: "srv-1",
      },
      runToolRawNameMap: {
        blocked_mcp: "blocked_raw",
        gated_mcp: "gated_raw",
        auto_mcp: "auto_raw",
      },
      internalToolOverrides: {
        search_knowledge_base: "block",
        load_skill: "block",
        manage_skill: "block",
      },
      autoApprovedMcpToolsByServer: { "srv-1": ["auto_raw"] },
      blockedMcpToolsByServer: { "srv-1": ["blocked_raw"] },
      userId: "u1",
      skillCatalog: [{ id: "sk-1", name: "skill-1", description: "d" } as any],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      linkedSubagents: [
        {
          id: "agent-1",
          name: "Worker",
          tools: [],
          knowledgebaseIds: ["kb-1"],
          guardrails: {
            maxSteps: 3,
            isolateTools: true,
            scratchpadAccess: "read-write",
          },
        } as any,
      ],
      resolvedProvider: {
        modelId: "m1",
        sdkProvider: { chat: vi.fn(() => "model") },
        modelRow: { contextWindow: 8000 },
      } as any,
    });

    // Blocked internal & MCP tools removed before isToolAllowed
    expect(res.filteredTools.search_knowledge_base).toBeUndefined();
    expect(res.filteredTools.blocked_mcp).toBeUndefined();
    expect(res.filteredTools.load_skill).toBeUndefined();
    expect(res.filteredTools.manage_skill).toBeUndefined();
    expect(res.filteredTools.auto_mcp).toBeDefined();
    expect(res.filteredTools.delegate_task).toBeDefined();

    // Verify subagent builder enforces fail-closed approval stripping in ask mode
    const dispatchArgs = mockCreateSubagentDispatchTool.mock.calls[0]?.[0];
    expect(dispatchArgs?.internalToolOverrides).toEqual({
      search_knowledge_base: "block",
      load_skill: "block",
      manage_skill: "block",
    });
    const isolated = await dispatchArgs?.buildIsolatedTools?.({
      id: "agent-1",
      name: "Worker",
      tools: [
        "srv-1:tool:blocked_mcp",
        "srv-1:tool:gated_mcp",
        "srv-1:tool:auto_mcp",
      ],
      knowledgebaseIds: [],
    } as any);
    expect(isolated?.blocked_mcp).toBeUndefined();
    expect(isolated?.gated_mcp).toBeUndefined();
    expect(isolated?.auto_mcp).toBeDefined();

    const kbTools = await dispatchArgs?.buildKnowledgebaseTools?.(["kb-1"]);
    expect(kbTools).toEqual({});

    // Also verifies delegate_task itself is skipped when blocked
    const delegateBlocked = filterStepTools({
      step: baseStep,
      workflowRow: {
        tools: [INTERNAL_TOOL_IDS.DELEGATE_TASK],
        requiresFileUpload: false,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"] },
      },
      allServers: [],
      runMcpTools: {},
      runToolSourceMap: {},
      internalToolOverrides: { delegate_task: "block" },
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      linkedSubagents: [{ id: "agent-1", name: "W", tools: [], knowledgebaseIds: [] } as any],
      resolvedProvider: {
        modelId: "m1",
        sdkProvider: { chat: vi.fn(() => "model") },
      } as any,
    });
    expect(delegateBlocked.filteredTools.delegate_task).toBeUndefined();

    // Falls back to runtime toolName when runToolRawNameMap is omitted
    const blockedWithoutRawMap = filterStepTools({
      step: { ...baseStep, subagentIds: [] },
      workflowRow: {
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"] },
      },
      allServers: [{ id: "srv-1", name: "Srv1" }],
      runMcpTools: { danger_tool: { execute: vi.fn() } },
      runToolSourceMap: { danger_tool: "Srv1" },
      runToolServerIdMap: { danger_tool: "srv-1" },
      blockedMcpToolsByServer: { "srv-1": ["danger_tool"] },
      userId: "u1",
      skillCatalog: [],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
    });
    expect(blockedWithoutRawMap.filteredTools.danger_tool).toBeUndefined();
  });

  it("loads skills under configOwnerId and passes trustedConfigKbIds for subagent KB tools", async () => {
    const skillSpy = vi.spyOn(registerSkillToolModule, "registerSkillTool");
    filterStepTools({
      step: {
        kind: "ai_step",
        variableName: "s1",
        prompt: "Use owner config",
        mcpServerIds: [],
        toolIds: [INTERNAL_TOOL_IDS.DELEGATE_TASK],
        subagentIds: ["agent-1"],
        agentId: "agent-1",
        requiresReview: false,
      },
      workflowRow: {
        tools: [],
        requiresFileUpload: false,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"] },
      },
      allServers: [],
      runMcpTools: {},
      runToolSourceMap: {},
      userId: "actor-1",
      configOwnerId: "owner-1",
      skillCatalog: [
        {
          id: "sk-1",
          name: "owner-skill",
          displayName: "Owner Skill",
          description: "d",
          enabled: true,
        },
      ],
      activeWorkbookFilePath: null,
      currentAttachmentRows: [],
      linkedSubagents: [
        { id: "agent-1", name: "W", tools: [], knowledgebaseIds: ["kb-owner"] } as any,
      ],
      resolvedProvider: {
        modelId: "m1",
        sdkProvider: { chat: vi.fn(() => "model") },
      } as any,
    });

    expect(skillSpy).toHaveBeenCalledWith("owner-1", {
      agentId: "agent-1",
    });

    const dispatchArgs = mockCreateSubagentDispatchTool.mock.calls.at(-1)?.[0];
    await dispatchArgs?.buildKnowledgebaseTools?.(["kb-owner"]);
    expect(registerKnowledgebaseTool).toHaveBeenLastCalledWith(
      ["kb-owner"],
      true,
      "actor-1",
      expect.objectContaining({
        trustedConfigKbIds: ["kb-owner"],
      }),
    );
    skillSpy.mockRestore();
  });
});
