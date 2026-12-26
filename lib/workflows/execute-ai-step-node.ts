import { generateText, isStepCount, type ModelMessage } from "ai";
import { env } from "@/config/env";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import { isInternalToolBlocked } from "@/config/tool-approval";
import { buildApprovalResumeMessages } from "@/lib/chat/build-approval-resume";
import { expandUiTemplateSnapshots } from "@/lib/chat/expand-ui-template-snapshots";
import { generateStructuredObject } from "@/lib/chat/generate-structured-object";
import {
  classifyAiStepError,
  collectStepTurnOutputs,
  extractResumedToolResults,
} from "@/lib/workflows/ai-step-turn-outputs";
import {
  buildZodSchemaFromOutputFields,
  formatStructuredOutputSummary,
} from "@/lib/workflows/build-structured-output-zod";
import { compileWorkflowTemplate } from "@/lib/workflows/compile-template";
import { handleStepArtifactOutput } from "@/lib/workflows/step-artifact-output";
import { buildStepSystemPrompt } from "@/lib/workflows/step-system-prompt";
import {
  assertStepModelCapabilities,
  filterStepTools,
  isStepInteractiveUiEnabled,
  resolveEffectiveCanvasMode,
  resolveStepCanvasPolicy,
  resolveStepFileContext,
} from "@/lib/workflows/step-tool-filtering";
import { failWorkflowRun } from "@/lib/workflows/workflow-run-db";
import {
  applyCanvasToolEnforcement,
  extractWorkflowPendingApprovals,
  resolveWorkflowToolApprovalMap,
} from "@/lib/workflows/workflow-tool-approval";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type {
  ExecuteAiStepNodeParams,
  ExecuteAiStepNodeResult,
} from "@/types/lib/workflows/execute-ai-step-node";
import type { ResolvedProvider } from "@/types/provider/resolved-provider";
import type { ToolCallState } from "@/types/tool/tool-call";
import type { StructuredOutputField } from "@/types/workflows/workflow";

/** Runs structured JSON extraction against the configured Zod schema using the step model. */
async function runStructuredExtraction(params: {
  model: ReturnType<ResolvedProvider["sdkProvider"]["chat"]>;
  fields: StructuredOutputField[];
  variableName: string;
  nodeName: string;
  system: string;
  prompt: string;
  abortSignal?: AbortSignal;
}): Promise<Record<string, unknown>> {
  const outputSchema = buildZodSchemaFromOutputFields(params.fields);
  return (await generateStructuredObject({
    model: params.model,
    schema: outputSchema,
    schemaName: params.variableName || "step_output",
    schemaDescription: `Structured output for workflow step "${params.nodeName}"`,
    system: params.system,
    prompt: params.prompt,
    timeout: EXECUTION_TIMEOUTS.LLM_STREAM,
    ...(params.abortSignal ? { abortSignal: params.abortSignal } : {}),
  })) as Record<string, unknown>;
}

/** Prepares prompt, tools, model, and execution options for an AI step node. */
async function prepareAiStepExecution(params: ExecuteAiStepNodeParams) {
  const {
    nodeId,
    userId,
    configOwnerId,
    data,
    workflow,
    context,
    resolvedProvider,
    allServers,
    runMcpTools,
    runToolSourceMap,
    runToolServerIdMap,
    runToolRawNameMap,
    internalToolOverrides,
    autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer,
    kbContext,
    skillCatalog,
    preloadedSkills,
    linkedSubagents,
    currentAttachmentRows,
    activeArtifact,
    dryRun,
    approvalResume,
    agentPersonaPrompt,
    effectiveTools,
  } = params;

  const isStructured = data.outputMode === "structured";
  const structuredFields = data.structuredOutputSchema?.fields ?? [];
  const effectiveStepData = {
    ...data,
    canvasMode: resolveEffectiveCanvasMode(data),
  };

  const compiledPrompt = compileWorkflowTemplate(data.prompt, context);
  const {
    filteredTools,
    toolSourceMap,
    toolServerIdMap,
    toolRawNameMap,
    stepServerNames,
  } = filterStepTools({
    step: effectiveTools
      ? { ...effectiveStepData, toolIds: effectiveTools }
      : effectiveStepData,
    workflowRow: effectiveTools
      ? { ...workflow, tools: effectiveTools }
      : workflow,
    allServers,
    runMcpTools,
    runToolSourceMap,
    runToolServerIdMap,
    runToolRawNameMap,
    internalToolOverrides,
    autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer,
    userId,
    configOwnerId,
    skillCatalog,
    dryRun,
    linkedSubagents,
    resolvedProvider,
  });

  assertStepModelCapabilities(
    resolvedProvider,
    filteredTools,
    currentAttachmentRows,
  );

  const canvasPolicy = resolveStepCanvasPolicy(
    effectiveStepData.canvasMode,
    workflow.canvasConfig,
  );
  const enforcedTools = applyCanvasToolEnforcement(
    filteredTools,
    canvasPolicy.enforcedType,
  );
  const approvalMap = resolveWorkflowToolApprovalMap(
    Object.keys(enforcedTools),
    data.toolApprovalMode,
    workflow.approvalConfig,
    toolSourceMap,
    toolServerIdMap,
    toolRawNameMap,
    {
      internalToolOverrides,
      autoApprovedMcpToolsByServer,
      blockedMcpToolsByServer,
    },
  );

  const fileContext =
    params.fileContext !== undefined
      ? params.fileContext
      : await resolveStepFileContext(currentAttachmentRows, userId);

  const baseSystemPrompt = buildStepSystemPrompt({
    compiledPrompt,
    nodeData: data,
    workflowRow: {
      globalContext: workflow.globalContext,
      canvasConfig: workflow.canvasConfig,
      approvalConfig: workflow.approvalConfig,
      tools: effectiveTools ?? workflow.tools,
    },
    filteredTools: enforcedTools,
    skillCatalog,
    preloadedSkills,
    kbContext,
    fileContext,
    dryRun,
    linkedSubagents,
    activeArtifact,
    agentPersonaPrompt,
    availableUiTemplates: params.availableUiTemplates,
  });

  const interactiveUiEnabled =
    !isInternalToolBlocked("interactive_ui", internalToolOverrides) &&
    isStepInteractiveUiEnabled(
      data,
      { tools: effectiveTools ?? workflow.tools },
      canvasPolicy,
    );

  const hasDeniedDecision = Boolean(
    approvalResume?.decisions.some((d) => !d.approved),
  );
  const systemPrompt = hasDeniedDecision
    ? `${baseSystemPrompt}\n\n---\n\n## Tool Approval Policy\nIf the user denied a tool call, do NOT retry that exact tool call. Acknowledge the denial and proceed with alternative approaches or ask the user how they would like to proceed.`
    : baseSystemPrompt;

  const initialUserMessage = "Please execute the task.";
  const messages: ModelMessage[] = approvalResume
    ? [
        ...approvalResume.messages,
        ...buildApprovalResumeMessages(
          approvalResume.pendingApprovals,
          approvalResume.decisions,
        ),
      ]
    : [{ role: "user", content: initialUserMessage }];

  return {
    isStructured,
    structuredFields,
    enforcedTools,
    toolSourceMap,
    toolServerIdMap,
    stepServerNames,
    approvalMap,
    systemPrompt,
    initialUserMessage,
    messages,
    model: resolvedProvider.sdkProvider.chat(resolvedProvider.modelId),
    hasTools: Object.keys(enforcedTools).length > 0,
    interactiveUiEnabled,
    nodeId,
  };
}

/** Builds the instruction block for the initial tool-calling pass of a two-pass AI step. */
function buildPass1Instructions(
  systemPrompt: string,
  isStructured: boolean,
  hasTools: boolean,
  structuredFields: StructuredOutputField[],
): string {
  if (!isStructured || !hasTools) {
    return systemPrompt;
  }
  const fieldList = structuredFields
    .map(
      (f) =>
        `- ${f.name} (${f.type})${f.description ? `: ${f.description}` : ""}`,
    )
    .join("\n");
  return `${systemPrompt}\n\nTarget structured output fields (ensure your final response includes all facts needed for these fields):\n${fieldList}`;
}

/** Runs a follow-up structured extraction pass after tool calls complete. */
async function extractStructuredOutputAfterTools(params: {
  model: ReturnType<ResolvedProvider["sdkProvider"]["chat"]>;
  fields: StructuredOutputField[];
  variableName: string;
  nodeName: string;
  resultText: string;
  toolCalls: ToolCallState[];
  abortSignal?: AbortSignal;
}): Promise<Record<string, unknown>> {
  const {
    model,
    fields,
    variableName,
    nodeName,
    resultText,
    toolCalls,
    abortSignal,
  } = params;
  const toolResultsText =
    toolCalls.length > 0
      ? toolCalls
          .map((tc) => {
            const serialized =
              typeof tc.result === "string"
                ? tc.result
                : JSON.stringify(tc.result ?? null);
            return `[${tc.toolName}]: ${serialized.slice(0, 2000)}`;
          })
          .join("\n")
      : "";
  const extractionPrompt = [
    resultText || "Extract structured output from the completed task.",
    toolResultsText ? `Tool outputs:\n${toolResultsText}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return runStructuredExtraction({
    model,
    fields,
    variableName,
    nodeName,
    system:
      "Extract and format the final response into the required structured JSON schema.",
    prompt: extractionPrompt,
    abortSignal,
  });
}

/**
 * Executes an `ai_step` workflow node: compiles prompt templates, enforces canvas policies
 * and tool execution approvals, runs AI SDK `generateText`, and persists output artifacts.
 */
export async function executeAiStepNode(
  params: ExecuteAiStepNodeParams,
): Promise<ExecuteAiStepNodeResult> {
  const {
    runId,
    nodeId,
    nodeName,
    stepIndex,
    userId,
    configOwnerId,
    data,
    workflow,
    runMcpTools,
    runToolSourceMap,
    currentAttachmentRows,
    currentOutputAttachmentIds,
    activeArtifact,
    abortSignal,
    emit,
    approvalResume,
  } = params;

  try {
    const isStructured = data.outputMode === "structured";
    const structuredFields = data.structuredOutputSchema?.fields ?? [];
    if (isStructured && structuredFields.length === 0) {
      const errorMessage =
        "Structured output mode requires at least one output field.";
      await failWorkflowRun(runId, nodeId, errorMessage, emit);
      return {
        status: "failed",
        errorMessage,
      };
    }

    const prepared = await prepareAiStepExecution(params);

    if (prepared.isStructured && !prepared.hasTools) {
      const structuredOutput = await runStructuredExtraction({
        model: prepared.model,
        fields: prepared.structuredFields,
        variableName: data.variableName,
        nodeName,
        system: prepared.systemPrompt,
        prompt: prepared.initialUserMessage,
        abortSignal,
      });

      return {
        status: "completed",
        summary: formatStructuredOutputSummary(structuredOutput),
        structuredOutput,
        artifact: null,
        currentOutputAttachmentIds,
        currentAttachmentRows,
        toolCalls: [],
      };
    }

    const pass1Instructions = buildPass1Instructions(
      prepared.systemPrompt,
      prepared.isStructured,
      prepared.hasTools,
      prepared.structuredFields,
    );

    const hasUserApproval = Object.values(prepared.approvalMap).includes(
      "user-approval",
    );
    const result = await generateText({
      model: prepared.model,
      instructions: pass1Instructions,
      messages: prepared.messages,
      ...(prepared.hasTools ? { tools: prepared.enforcedTools } : {}),
      ...(prepared.hasTools && hasUserApproval
        ? {
            toolApproval: prepared.approvalMap,
            experimental_toolApprovalSecret:
              env.TOOL_APPROVAL_SECRET ?? env.ENCRYPTION_SECRET,
          }
        : {}),
      stopWhen: isStepCount(env.CHAT_MAX_STEPS),
      maxRetries: 1,
      timeout: EXECUTION_TIMEOUTS.LLM_STREAM,
      ...(abortSignal ? { abortSignal } : {}),
    });

    const { pendingApprovals, approvalMessages } =
      extractWorkflowPendingApprovals({
        priorMessages: prepared.messages,
        responseMessages: result.responseMessages ?? [],
        toolSourceMap: prepared.toolSourceMap,
        toolServerIdMap: prepared.toolServerIdMap,
      });

    if (pendingApprovals.length > 0) {
      return {
        status: "awaiting_tool_approval",
        pendingApprovals,
        approvalMessages,
        toolCalls: [],
      };
    }

    const turn = await collectStepTurnOutputs({
      steps: result.steps ?? [],
      resumedResults: extractResumedToolResults(approvalResume?.messages),
      toolSourceMap: prepared.toolSourceMap,
      nodeId,
      emit,
    });

    const persisted = await handleStepArtifactOutput({
      nodeId,
      stepName: nodeName,
      stepIndex,
      userId,
      runId,
      stepArtifact: turn.stepArtifact,
      persistedAttachmentIds: turn.persistedAttachmentIds,
      hasPersistedSpreadsheet: turn.hasPersistedSpreadsheet,
      stepHasSpreadsheetMutations: turn.stepHasSpreadsheetMutations,
      activeWorkbookFilePath: turn.activeWorkbookFilePath,
      currentOutputAttachmentIds,
      currentAttachmentRows,
      runMcpTools,
      runToolSourceMap,
      stepServerNames: prepared.stepServerNames,
      enforcedTools: prepared.enforcedTools,
      approvalMap: prepared.approvalMap,
      abortSignal,
      emit,
    });

    if (!persisted.success) {
      return {
        status: "failed",
        errorMessage: `Step "${nodeName}" failed artifact persistence`,
      };
    }

    const rawArtifact = (persisted.stepArtifact as ArtifactData | null) ?? null;
    const artifact =
      rawArtifact &&
      workflow.canvasConfig.sharedCanvas !== false &&
      activeArtifact?.id &&
      rawArtifact.type === activeArtifact.type
        ? { ...rawArtifact, id: activeArtifact.id }
        : rawArtifact;

    const uiSnapshots =
      !prepared.isStructured &&
      prepared.interactiveUiEnabled &&
      result.text?.includes("$use")
        ? await expandUiTemplateSnapshots(configOwnerId ?? userId, result.text)
        : undefined;

    const structuredOutput = prepared.isStructured
      ? await extractStructuredOutputAfterTools({
          model: prepared.model,
          fields: prepared.structuredFields,
          variableName: data.variableName,
          nodeName,
          resultText: result.text,
          toolCalls: turn.toolCalls,
          abortSignal,
        })
      : undefined;

    return {
      status: "completed",
      summary: structuredOutput
        ? formatStructuredOutputSummary(structuredOutput)
        : result.text || "Step completed.",
      ...(structuredOutput ? { structuredOutput } : {}),
      artifact,
      ...(uiSnapshots ? { uiSnapshots } : {}),
      outputAttachmentId: persisted.stepOutputAttachmentId,
      currentOutputAttachmentIds: persisted.currentOutputAttachmentIds,
      currentAttachmentRows: persisted.currentAttachmentRows,
      toolCalls: turn.toolCalls,
    };
  } catch (err) {
    const classified = classifyAiStepError(err);
    await failWorkflowRun(runId, nodeId, classified.message, emit, {
      code: classified.code,
      emitMessage: `Node "${nodeName}" failed: ${classified.message}`,
    });
    return {
      status: "failed",
      errorMessage: classified.message,
      errorCode: classified.code,
    };
  }
}
