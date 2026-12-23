import type { ToolExecutionOptions, ToolSet } from "ai";
import * as xlsx from "xlsx";
import { extractBinaryFilePayload } from "@/lib/attachments/file-payload-extractor";
import { resolveDownloadToolName } from "@/lib/attachments/resolve-download-tool-name";
import { getLogger } from "@/lib/logger";
import { assertZipBufferWithinBounds } from "@/lib/utils/zip-bounds";
import type { AttachmentRow } from "@/lib/workflows/build-file-context";
import { persistWorkflowArtifact } from "@/lib/workflows/persist-artifact";

const log = getLogger(["app", "workflows", "workbook-fallback"]);

function buildWorkbookFallbackArtifact(
  fileContent: string,
  stepIndex: number,
  stepName: string,
  attachmentName: string,
): Record<string, unknown> | null {
  try {
    const buf = Buffer.from(fileContent, "base64");
    assertZipBufferWithinBounds(buf);
    const wb = xlsx.read(buf, { type: "buffer" });
    const sheets = wb.SheetNames.map((name) => {
      const rawData = xlsx.utils.sheet_to_json(wb.Sheets[name], {
        header: 1,
      }) as unknown[][];
      return { name, data: rawData.slice(0, 500) };
    });
    return {
      id: `step-${stepIndex}-wb`,
      type: "spreadsheet",
      title: `${stepName} - ${attachmentName}`,
      content: JSON.stringify({ sheets }),
      messageId: `step-${stepIndex}`,
    };
  } catch (parseErr) {
    log.warn("Failed to build spreadsheet artifact from downloaded workbook", {
      stepIndex,
      error: (parseErr as Error).message,
    });
    return null;
  }
}

function isStepToolExecutable(
  name: string,
  runToolSourceMap: Record<string, string>,
  stepServerNames: Set<string>,
  runMcpTools: ToolSet,
): boolean {
  const src = runToolSourceMap[name];
  return Boolean(
    src &&
      stepServerNames.has(src) &&
      typeof runMcpTools[name]?.execute === "function",
  );
}

function resolveStepDownloadToolName(
  runToolSourceMap: Record<string, string>,
  stepServerNames: Set<string>,
  runMcpTools: ToolSet,
): string | null {
  const executableTools = Object.keys(runMcpTools).filter((name) =>
    isStepToolExecutable(name, runToolSourceMap, stepServerNames, runMcpTools),
  );
  return resolveDownloadToolName(executableTools);
}

/** Parameters for `applyDownloadFallbackIfMutated`. */
export interface ApplyDownloadFallbackParams {
  shouldTry: boolean;
  currentWorkbookPath: string | null;
  stepIndex: number;
  stepName: string;
  userId: string;
  runId: string;
  defaultFilename: string;
  runMcpTools: ToolSet;
  runToolSourceMap: Record<string, string>;
  stepServerNames: Set<string>;
  currentOutputIds: string[];
  artifact: Record<string, unknown> | null;
  applyPersistedOutput: (
    persisted: { attachmentRow: AttachmentRow; outputAttachmentIds: string[] },
    currentOutputIds: string[],
  ) => {
    currentOutputIds: string[];
    currentRows: AttachmentRow[];
    stepOutputAttachmentId: string;
  };
}

/**
 * Executes fallback download when spreadsheet mutations occurred without explicit `manage_artifact` persistence.
 */
export async function applyDownloadFallbackIfMutated(
  params: ApplyDownloadFallbackParams,
): Promise<{
  currentOutputIds: string[];
  currentRows: AttachmentRow[];
  stepOutputAttachmentId: string;
  artifact: Record<string, unknown> | null;
} | null> {
  if (!params.shouldTry || !params.currentWorkbookPath) {
    return null;
  }

  const downloadToolName = resolveStepDownloadToolName(
    params.runToolSourceMap,
    params.stepServerNames,
    params.runMcpTools,
  );
  if (!downloadToolName) return null;

  const downloadTool = params.runMcpTools[downloadToolName]!;

  const toolOptions: ToolExecutionOptions<unknown> = {
    toolCallId: `fallback-${params.stepIndex}`,
    messages: [],
    context: undefined,
  };

  try {
    const downloaded = await downloadTool.execute!(
      {
        file_path: params.currentWorkbookPath,
        path: params.currentWorkbookPath,
      },
      toolOptions,
    );
    const downloadPayload = extractBinaryFilePayload(downloaded);
    if (!downloadPayload) return null;

    const persisted = await persistWorkflowArtifact(
      {
        kind: "download",
        fileContent: downloadPayload.base64,
        filename: downloadPayload.filename || params.defaultFilename,
        stepIndex: params.stepIndex,
      },
      params.userId,
      params.runId,
    );
    if (!persisted) return null;

    const fallbackArtifact = buildWorkbookFallbackArtifact(
      downloadPayload.base64,
      params.stepIndex,
      params.stepName,
      persisted.attachmentRow.name,
    );

    const applied = params.applyPersistedOutput(
      persisted,
      params.currentOutputIds,
    );

    return {
      ...applied,
      artifact:
        !params.artifact && fallbackArtifact
          ? fallbackArtifact
          : params.artifact,
    };
  } catch (downloadErr) {
    log.warn("download_file fallback persistence failed", {
      runId: params.runId,
      stepIndex: params.stepIndex,
      error:
        downloadErr instanceof Error
          ? downloadErr.message
          : String(downloadErr),
    });
    return null;
  }
}
