import { describe, expect, it } from "vitest";
import { buildStepSystemPrompt } from "@/lib/workflows/step-system-prompt";
import type {
  AiStepNodeData,
  WorkflowCanvasConfig,
} from "@/types/workflows/workflow";

const baseNodeData: AiStepNodeData = {
  kind: "ai_step",
  variableName: "step1",
  prompt: "Summarize the input",
  mcpServerIds: [],
  toolIds: [],
  requiresReview: false,
};

const defaultCanvasConfig: WorkflowCanvasConfig = {
  enabled: false,
  allowedTypes: ["markdown"],
  defaultType: "any",
};

describe("buildStepSystemPrompt", () => {
  it("uses default assistant role when agentPersonaPrompt is omitted or whitespace", () => {
    const prompt = buildStepSystemPrompt({
      compiledPrompt: "Summarize the input",
      nodeData: baseNodeData,
      workflowRow: { globalContext: null, canvasConfig: defaultCanvasConfig },
      filteredTools: {},
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
      agentPersonaPrompt: "   ",
    });

    expect(prompt).toContain(
      "You are a helpful AI assistant performing a workflow node task.",
    );
    expect(prompt).not.toContain("Agent Persona:");
    expect(prompt).toContain("Instructions for this node:\nSummarize the input");
  });

  it("injects agentPersonaPrompt ahead of node instructions when provided", () => {
    const prompt = buildStepSystemPrompt({
      compiledPrompt: "Audit the SQL query",
      nodeData: baseNodeData,
      workflowRow: { globalContext: null, canvasConfig: defaultCanvasConfig },
      filteredTools: {},
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
      agentPersonaPrompt: "You are a strict PostgreSQL performance auditor.",
    });

    const personaIdx = prompt.indexOf(
      "Agent Persona:\nYou are a strict PostgreSQL performance auditor.",
    );
    const instructionsIdx = prompt.indexOf(
      "Instructions for this node:\nAudit the SQL query",
    );

    expect(personaIdx).toBeGreaterThanOrEqual(0);
    expect(instructionsIdx).toBeGreaterThan(personaIdx);
    expect(prompt).not.toContain(
      "You are a helpful AI assistant performing a workflow node task.",
    );
  });

  it("includes interactive UI catalog, workflow sendChatMessage prohibition, and template list when enabled", () => {
    const prompt = buildStepSystemPrompt({
      compiledPrompt: "Render KPI dashboard",
      nodeData: { ...baseNodeData, canvasMode: "ui" },
      workflowRow: {
        globalContext: null,
        canvasConfig: { enabled: true, allowedTypes: ["ui"], defaultType: "ui" },
      },
      filteredTools: {
        manage_artifact: {} as any,
        load_ui_template: {} as any,
      },
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
      availableUiTemplates: [
        { name: "kpi-card", description: "KPI summary", defaultState: { value: 0 } },
      ],
    });

    expect(prompt).toContain("Do NOT use the `sendChatMessage` action");
    expect(prompt).not.toContain("submitWorkflowInput");
    expect(prompt).toContain("<available_ui_templates>");
    expect(prompt).toContain("kpi-card");
    expect(prompt).toContain("load_ui_template");
    expect(prompt).toContain("'ui': Use for interactive Shadcn UI dashboards");
  });

  it("documents submitWorkflowInput only when step has after-review gate enabled", () => {
    const afterGatePrompt = buildStepSystemPrompt({
      compiledPrompt: "Collect reviewer sign-off",
      nodeData: {
        ...baseNodeData,
        canvasMode: "ui",
        requiresReview: true,
      },
      workflowRow: {
        globalContext: null,
        canvasConfig: { enabled: true, allowedTypes: ["ui"], defaultType: "ui" },
      },
      filteredTools: { manage_artifact: {} as any },
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
    });
    expect(afterGatePrompt).toContain("submitWorkflowInput");

    const beforeGatePrompt = buildStepSystemPrompt({
      compiledPrompt: "Collect reviewer sign-off",
      nodeData: {
        ...baseNodeData,
        canvasMode: "ui",
        requiresReview: true,
        reviewTiming: "before",
      },
      workflowRow: {
        globalContext: null,
        canvasConfig: { enabled: true, allowedTypes: ["ui"], defaultType: "ui" },
      },
      filteredTools: { manage_artifact: {} as any },
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
    });
    expect(beforeGatePrompt).not.toContain("submitWorkflowInput");

    const inheritedBeforeGatePrompt = buildStepSystemPrompt({
      compiledPrompt: "Collect reviewer sign-off",
      nodeData: {
        ...baseNodeData,
        canvasMode: "ui",
        requiresReview: true,
      },
      workflowRow: {
        globalContext: null,
        canvasConfig: { enabled: true, allowedTypes: ["ui"], defaultType: "ui" },
        approvalConfig: {
          defaultReviewGate: "before",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      filteredTools: { manage_artifact: {} as any },
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
    });
    expect(inheritedBeforeGatePrompt).not.toContain("submitWorkflowInput");
  });

  it("omits interactive UI catalog for structured output steps and warns on incompatible sharedCanvas types", () => {
    const structuredPrompt = buildStepSystemPrompt({
      compiledPrompt: "Extract fields",
      nodeData: { ...baseNodeData, outputMode: "structured", canvasMode: "ui" },
      workflowRow: {
        globalContext: null,
        canvasConfig: { enabled: true, allowedTypes: ["ui"], defaultType: "ui" },
      },
      filteredTools: {},
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
      availableUiTemplates: [
        { name: "kpi-card", description: "KPI summary", defaultState: {} },
      ],
    });
    expect(structuredPrompt).not.toContain("Do NOT use the `sendChatMessage` action");
    expect(structuredPrompt).not.toContain("<available_ui_templates>");

    const incompatiblePrompt = buildStepSystemPrompt({
      compiledPrompt: "Render UI widget",
      nodeData: { ...baseNodeData, canvasMode: "ui" },
      workflowRow: {
        globalContext: null,
        canvasConfig: {
          enabled: true,
          allowedTypes: ["spreadsheet", "ui"],
          sharedCanvas: true,
        },
      },
      filteredTools: { manage_artifact: {} as any },
      skillCatalog: [],
      preloadedSkills: [],
      kbContext: "",
      fileContext: "",
      activeArtifact: {
        id: "art-ss",
        type: "spreadsheet",
        title: "Sheet",
        content: "{}",
      },
    });
    expect(incompatiblePrompt).toContain("differs from the existing shared artifact type");
    expect(incompatiblePrompt).not.toContain("preserving existing data/rows/sections");
  });

  it("includes dry run, global/kb/file context, preloaded skills, skill catalog, subagents, and compatible sharedCanvas", () => {
    const prompt = buildStepSystemPrompt({
      compiledPrompt: "Draft report",
      nodeData: baseNodeData,
      workflowRow: {
        globalContext: "Company Q4 review",
        canvasConfig: {
          enabled: true,
          allowedTypes: ["markdown", "ui"],
          defaultType: "any",
          sharedCanvas: true,
        },
      },
      filteredTools: {
        manage_artifact: {} as any,
        delegate_task: {} as any,
      },
      skillCatalog: [{ id: "s1", name: "sql-skill", description: "SQL helper" } as any],
      preloadedSkills: [
        { id: "s1", name: "sql-skill", content: "Use EXPLAIN ANALYZE." } as any,
      ],
      kbContext: "Revenue grew 20%",
      fileContext: "File: metrics.csv",
      dryRun: true,
      linkedSubagents: [
        { id: "a1", name: "Analyst", description: "Analyzes data" } as any,
      ],
      activeArtifact: {
        id: "art-md",
        type: "markdown",
        title: "",
        content: "# Hello",
      },
    });

    expect(prompt).toContain("Untitled Artifact");

    expect(prompt).toContain("DRY RUN MODE");
    expect(prompt).toContain("Company Q4 review");
    expect(prompt).toContain("Revenue grew 20%");
    expect(prompt).toContain("Use EXPLAIN ANALYZE.");
    expect(prompt).toContain("sql-skill");
    expect(prompt).toContain("Allowed canvas formats: markdown, ui.");
    expect(prompt).toContain("preserving existing data/rows/sections");
    expect(prompt).toContain("Analyst");
    expect(prompt).toContain("File: metrics.csv");
  });
});
