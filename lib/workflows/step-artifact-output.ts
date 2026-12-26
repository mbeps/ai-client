import { InvalidArtifactFormatError } from "@/lib/error/invalid-artifact-format-error";
import { persistWorkflowArtifact } from "@/lib/workflows/persist-artifact";
import { applyDownloadFallbackIfMutated } from "@/lib/workflows/step-workbook-fallback";
import { failWorkflowRun } from "@/lib/workflows/workflow-run-db";
import type { Attachment } from "@/types/db/chat-schema";
import type {
  HandleStepArtifactOutputParams,
  HandleStepArtifactOutputResult,
} from "@/types/lib/workflows/step-artifact-output";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

/** Persists an explicitly generated artifact for a workflow step output. */
async function persistExplicitStepArtifact(
  artifact: Record<string, unknown>,
  stepIndex: number,
  userId: string,
  runId: string,
  nodeId: string | undefined,
  stepName: string,
  emit: (data: WorkflowStreamEvent) => Promise<void> | void,
) {
  try {
    const persisted = await persistWorkflowArtifact(
      { kind: "artifact", artifact, stepIndex },
      userId,
      runId,
    );
    return { success: true as const, persisted };
  } catch (err) {
    if (err instanceof InvalidArtifactFormatError) {
      const msg = `Step "${stepName}" produced invalid spreadsheet artifact: ${err.message}`;
      await failWorkflowRun(runId, nodeId, msg, emit, { code: err.code });
      return { success: false as const, error: err };
    }
    throw err;
  }
}

/** Merges persisted artifact metadata back onto the step output payload. */
function applyPersistedOutput(
  persisted: { attachmentRow: Attachment; outputAttachmentIds: string[] },
  currentOutputIds: string[],
) {
  return {
    currentOutputIds: Array.from(
      new Set([...currentOutputIds, ...persisted.outputAttachmentIds]),
    ),
    currentRows: [persisted.attachmentRow],
    stepOutputAttachmentId: persisted.attachmentRow.id,
  };
}

/**
 * Persists artifacts produced during an AI step, applies workbook download fallback if needed,
 * and fails closed if spreadsheet mutations occurred without persisted output.
 */
export async function handleStepArtifactOutput(
  params: HandleStepArtifactOutputParams,
): Promise<HandleStepArtifactOutputResult> {
  const {
    nodeId,
    stepName,
    stepIndex,
    userId,
    runId,
    stepArtifact,
    stepHasSpreadsheetMutations,
    activeWorkbookFilePath,
    currentOutputAttachmentIds,
    currentAttachmentRows,
    runMcpTools,
    runToolSourceMap,
    stepServerNames,
    emit,
  } = params;

  let currentOutputIds = Array.from(
    new Set([
      ...currentOutputAttachmentIds,
      ...(params.persistedAttachmentIds ?? []),
    ]),
  );
  let currentRows = [...currentAttachmentRows];
  let currentWorkbookPath = activeWorkbookFilePath;
  let artifact = stepArtifact;
  let stepOutputAttachmentId: string | undefined =
    params.persistedAttachmentIds?.at(-1);
  let stepPersistedSpreadsheetOutput = Boolean(params.hasPersistedSpreadsheet);

  const hasValidArtifact =
    artifact !== null &&
    typeof artifact.type === "string" &&
    typeof artifact.content === "string";

  if (artifact && hasValidArtifact) {
    const persistResult = await persistExplicitStepArtifact(
      artifact,
      stepIndex,
      userId,
      runId,
      nodeId,
      stepName,
      emit,
    );
    if (!persistResult.success) {
      return {
        success: false,
        stepArtifact: artifact,
        currentOutputAttachmentIds: currentOutputIds,
        currentAttachmentRows: currentRows,
      };
    }
    if (persistResult.persisted) {
      const applied = applyPersistedOutput(
        persistResult.persisted,
        currentOutputIds,
      );
      currentOutputIds = applied.currentOutputIds;
      currentRows = applied.currentRows;
      stepOutputAttachmentId = applied.stepOutputAttachmentId;
      // Only treat persisted spreadsheets as satisfying workbook mutations so a UI artifact cannot mask stale sheet data.
      if (artifact.type === "spreadsheet") {
        stepPersistedSpreadsheetOutput = true;
        currentWorkbookPath = null;
      }
    }
  }

  const fallbackResult = await applyDownloadFallbackIfMutated({
    shouldTry: stepHasSpreadsheetMutations && !stepPersistedSpreadsheetOutput,
    currentWorkbookPath,
    stepIndex,
    stepName,
    userId,
    runId,
    defaultFilename:
      currentRows[0]?.name || `step-${stepIndex + 1}-output.xlsx`,
    runMcpTools,
    runToolSourceMap,
    stepServerNames,
    enforcedTools: params.enforcedTools,
    approvalMap: params.approvalMap,
    abortSignal: params.abortSignal,
    currentOutputIds,
    artifact,
    applyPersistedOutput,
  });

  if (fallbackResult) {
    currentOutputIds = fallbackResult.currentOutputIds;
    currentRows = fallbackResult.currentRows;
    stepOutputAttachmentId = fallbackResult.stepOutputAttachmentId;
    artifact = fallbackResult.artifact;
    stepPersistedSpreadsheetOutput = true;
  }

  if (stepHasSpreadsheetMutations && !stepPersistedSpreadsheetOutput) {
    const errorMessage = `Step "${stepName}" changed workbook data, but no spreadsheet artifact output was persisted. Refusing to complete with stale output.`;
    await failWorkflowRun(runId, nodeId, errorMessage, emit);

    return {
      success: false,
      stepArtifact: artifact,
      currentOutputAttachmentIds: currentOutputIds,
      currentAttachmentRows: currentRows,
    };
  }

  return {
    success: true,
    stepArtifact: artifact,
    stepOutputAttachmentId,
    currentOutputAttachmentIds: currentOutputIds,
    currentAttachmentRows: currentRows,
  };
}
