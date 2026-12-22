import type { ToolSet } from "ai";
import { getWorkflowInteractiveUiSystemPrompt } from "@/lib/generative-ui/catalog";
import { formatUiTemplateCatalog } from "@/lib/generative-ui/template-utils";
import { formatActiveSkill } from "@/lib/skills/format-active-skill";
import { formatSkillCatalog } from "@/lib/skills/format-skill-catalog";
import { formatSubagentManifest } from "@/lib/subagents/format-subagent-manifest";
import {
  isStepInteractiveUiEnabled,
  resolveEffectiveCanvasMode,
  resolveStepCanvasPolicy,
} from "@/lib/workflows/step-tool-filtering";
import type { Agent } from "@/types/agent/agent";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { SkillSummary } from "@/types/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";
import type { UiTemplateSummary } from "@/types/ui-template/ui-template";
import type {
  AiStepNodeData,
  WorkflowApprovalConfig,
  WorkflowCanvasConfig,
} from "@/types/workflows/workflow";

const BASE_CANVAS_INSTRUCTIONS =
  "- Canvas & Artifact Tool (manage_artifact): The canvas preview tool is enabled. Use manage_artifact to present interactive content on the side canvas:\n" +
  "  - 'markdown': Use for text reports, summaries, code, emails, or structured documents.\n" +
  "  - 'spreadsheet': Use for tabular data. Pass { sheets: [{ name: 'SheetName', data: [[...]] }] }.\n" +
  "  - 'html': Use for interactive designs, UI mockups, or standalone HTML snippets.\n" +
  "  - 'mermaid': Use for diagrams, workflows, and charts.\n" +
  "  - 'ui': Use for interactive Shadcn UI dashboards, tables, charts, and widgets.";

const DRY_RUN_INSTRUCTION =
  "DRY RUN MODE: This is a dry run simulation. Do NOT perform any destructive or permanent mutations. Analyze and describe what actions would be taken without modifying persistent state.";

/** Parameters for `buildStepSystemPrompt`. */
export interface BuildStepSystemPromptParams {
  compiledPrompt: string;
  nodeData: AiStepNodeData;
  workflowRow: {
    globalContext: string | null;
    canvasConfig: WorkflowCanvasConfig;
    approvalConfig?: WorkflowApprovalConfig;
    tools?: string[];
  };
  filteredTools: ToolSet;
  skillCatalog: SkillSummary[];
  preloadedSkills: SkillRow[];
  kbContext: string;
  fileContext: string;
  dryRun?: boolean;
  linkedSubagents?: Agent[];
  activeArtifact?: ArtifactData | null;
  agentPersonaPrompt?: string;
  availableUiTemplates?: UiTemplateSummary[];
}

function buildInteractiveUiSection(params: {
  enabled: boolean;
  interactiveGate: boolean;
  availableUiTemplates?: UiTemplateSummary[];
  hasLoadUiTemplate: boolean;
}): string | null {
  if (!params.enabled) return null;
  const catalog =
    params.availableUiTemplates && params.availableUiTemplates.length > 0
      ? formatUiTemplateCatalog(
          params.availableUiTemplates,
          params.hasLoadUiTemplate,
        )
      : null;
  return [
    getWorkflowInteractiveUiSystemPrompt({
      interactiveGate: params.interactiveGate,
    }),
    catalog,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function buildSharedCanvasSection(params: {
  activeArtifact?: ArtifactData | null;
  enforcedType: string | null;
  sharedCanvas?: boolean;
  hasManageArtifact: boolean;
}): string | null {
  const { activeArtifact, enforcedType, sharedCanvas, hasManageArtifact } =
    params;
  if (!hasManageArtifact || !activeArtifact || sharedCanvas === false) {
    return null;
  }
  const isIncompatibleSharedCanvas =
    Boolean(enforcedType) &&
    (activeArtifact.type === "ui") !== (enforcedType === "ui");
  const guidance = isIncompatibleSharedCanvas
    ? `The required output format ("${enforcedType}") differs from the existing shared artifact type ("${activeArtifact.type}"). Call \`manage_artifact\` to create a standalone "${enforcedType}" artifact rather than merging incompatible formats.`
    : `You are collaborating on this shared Canvas artifact. When updating, appending to, or modifying it, call \`manage_artifact\` with the FULL updated content (preserving existing data/rows/sections from above unless instructed to replace them), and keep or update the artifact title to reflect the combined deliverable.`;

  return (
    `## Active Shared Canvas\n` +
    `The workflow currently has the following shared Canvas artifact from previous steps:\n\n` +
    `### "${activeArtifact.title || "Untitled Artifact"}" [${activeArtifact.type}]\n` +
    `\`\`\`${activeArtifact.type}\n${activeArtifact.content}\n\`\`\`\n\n` +
    guidance
  );
}

/**
 * Constructs the system prompt for a workflow AI step node, injecting canvas format directives when configured.
 */
export function buildStepSystemPrompt(
  params: BuildStepSystemPromptParams,
): string {
  const {
    compiledPrompt,
    nodeData,
    workflowRow,
    filteredTools,
    skillCatalog,
    preloadedSkills,
    kbContext,
    fileContext,
    dryRun,
    linkedSubagents,
    activeArtifact,
    agentPersonaPrompt,
    availableUiTemplates,
  } = params;

  const canvasPolicy = resolveStepCanvasPolicy(
    resolveEffectiveCanvasMode(nodeData),
    workflowRow.canvasConfig,
  );
  const hasManageArtifact =
    canvasPolicy.enabled && "manage_artifact" in filteredTools;

  let canvasInstruction: string | null = null;
  if (hasManageArtifact) {
    canvasInstruction = canvasPolicy.enforcedType
      ? `${BASE_CANVAS_INSTRUCTIONS}\nREQUIRED CANVAS FORMAT: You MUST call manage_artifact with type="${canvasPolicy.enforcedType}" to deliver this node's output.`
      : `${BASE_CANVAS_INSTRUCTIONS}\nAllowed canvas formats: ${canvasPolicy.allowedTypes.join(", ")}.`;
  }

  const interactiveUiSection = buildInteractiveUiSection({
    enabled: isStepInteractiveUiEnabled(
      nodeData,
      { tools: workflowRow.tools },
      canvasPolicy,
    ),
    interactiveGate:
      Boolean(nodeData.requiresReview) &&
      (nodeData.reviewTiming ??
        (workflowRow.approvalConfig?.defaultReviewGate === "before"
          ? "before"
          : "after")) === "after",
    availableUiTemplates,
    hasLoadUiTemplate: "load_ui_template" in filteredTools,
  });

  const sharedCanvasSection = buildSharedCanvasSection({
    activeArtifact,
    enforcedType: canvasPolicy.enforcedType,
    sharedCanvas: workflowRow.canvasConfig.sharedCanvas,
    hasManageArtifact,
  });

  const subagentManifest =
    "delegate_task" in filteredTools &&
    linkedSubagents &&
    linkedSubagents.length > 0
      ? formatSubagentManifest(linkedSubagents)
      : null;

  const trimmedPersona = agentPersonaPrompt?.trim();
  const sections: Array<string | null | undefined> = [
    dryRun ? DRY_RUN_INSTRUCTION : null,
    workflowRow.globalContext ? `Context:\n${workflowRow.globalContext}` : null,
    kbContext ? `Additional Knowledge Context:\n${kbContext}` : null,
    ...preloadedSkills.map((s) => formatActiveSkill(s)),
    skillCatalog.length > 0 ? formatSkillCatalog(skillCatalog) : null,
    trimmedPersona
      ? `Agent Persona:\n${trimmedPersona}`
      : "You are a helpful AI assistant performing a workflow node task.",
    `Instructions for this node:\n${compiledPrompt}`,
    "Use only the provided tools. After completing the task, briefly summarise what you did.",
    canvasInstruction,
    interactiveUiSection,
    sharedCanvasSection,
    subagentManifest,
    fileContext || null,
  ];

  return sections.filter(Boolean).join("\n\n");
}
