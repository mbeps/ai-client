import type { ToolExecutionOptions, ToolSet } from "ai";
import * as xlsx from "xlsx";
import { MAX_SPREADSHEET_SIZE_BYTES } from "@/config/attachments";
import { isDelimitedSpreadsheet } from "@/lib/artifacts/is-delimited-spreadsheet";
import { normaliseDelimitedSheet } from "@/lib/artifacts/normalise-delimited-sheet";
import { getExtension } from "@/lib/attachments/get-extension";
import { parsePersistedToolFileRef } from "@/lib/attachments/parse-persisted-tool-file-ref";
import { resolveDownloadToolName } from "@/lib/attachments/resolve-download-tool-name";
import { getLogger } from "@/lib/logger";
import { downloadObject } from "@/lib/storage/download-object";
import { assertZipBufferWithinBounds } from "@/lib/utils/zip-bounds";
import type { Attachment } from "@/types/db/chat-schema";
import type { PersistedToolFileRef } from "@/types/lib/attachments/persist-tool-file";
import type { ApplyDownloadFallbackParams } from "@/types/lib/workflows/step-workbook-fallback";

const log = getLogger(["app", "workflows", "workbook-fallback"]);

/** Extracts a persisted tool file reference from an unknown tool output value. */
function extractPersistedFileRef(raw: unknown): PersistedToolFileRef | null {
  const record = parsePersistedToolFileRef(raw);
  if (
    !record ||
    typeof record.key !== "string" ||
    typeof record.filename !== "string" ||
    typeof record.mimeType !== "string" ||
    typeof record.size !== "number"
  ) {
    return null;
  }
  return record as unknown as PersistedToolFileRef;
}

/** Builds a fallback workbook artifact from persisted spreadsheet tool outputs. */
async function buildWorkbookFallbackArtifact(
  attachment: Attachment,
  stepIndex: number,
  stepName: string,
  abortSignal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  try {
    const buf = await downloadObject(attachment.key, {
      maxBytes: MAX_SPREADSHEET_SIZE_BYTES,
      signal: abortSignal,
    });
    assertZipBufferWithinBounds(buf);
    const wb = xlsx.read(buf, { type: "buffer" });
    const isDelimited = isDelimitedSpreadsheet(
      getExtension(attachment.name),
      attachment.mimeType.toLowerCase(),
    );
    const sheets = wb.SheetNames.map((name) => {
      const sheet = wb.Sheets[name];
      if (isDelimited) normaliseDelimitedSheet(wb, sheet);
      const rawData = xlsx.utils.sheet_to_json(sheet, {
        header: 1,
      }) as unknown[][];
      return { name, data: rawData.slice(0, 500) };
    });
    return {
      id: `step-${stepIndex}-wb`,
      type: "spreadsheet",
      title: `${stepName} - ${attachment.name}`,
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

/** Returns `true` if a step tool entry exposes an executable handler. */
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

/** Resolves the preferred download tool name available for a workflow step. */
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

/**
 * Uses the step's download tool to persist spreadsheet mutations when explicit
 * `manage_artifact` persistence was not used.
 * The MCP persistence wrapper returns a `PersistedToolFileRef` for the stored file.
 *
 * @param params - Step context, available tools, and output persistence callback.
 * @returns Updated output state when a persisted file reference is available. The artifact
 *   is null if no preview can be built. Returns null when the fallback is ineligible,
 *   no reference is returned, or a tool operation throws; errors are logged.
 */
export async function applyDownloadFallbackIfMutated(
  params: ApplyDownloadFallbackParams,
): Promise<{
  currentOutputIds: string[];
  currentRows: Attachment[];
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

  if (
    (params.enforcedTools && !(downloadToolName in params.enforcedTools)) ||
    params.approvalMap?.[downloadToolName] === "user-approval"
  ) {
    return null;
  }

  const downloadTool = params.runMcpTools[downloadToolName]!;

  const toolOptions: ToolExecutionOptions<unknown> = {
    toolCallId: `fallback-${params.stepIndex}`,
    messages: [],
    context: undefined,
    ...(params.abortSignal ? { abortSignal: params.abortSignal } : {}),
  };

  try {
    const downloaded = await downloadTool.execute!(
      {
        file_path: params.currentWorkbookPath,
        path: params.currentWorkbookPath,
      },
      toolOptions,
    );
    const ref = extractPersistedFileRef(downloaded);
    if (!ref) return null;

    const attachmentRow: Attachment = {
      id: ref.attachmentId,
      messageId: null,
      workflowRunId: params.runId,
      userId: params.userId,
      name: ref.filename || params.defaultFilename,
      mimeType: ref.mimeType,
      size: ref.size,
      key: ref.key,
      extractedText: null,
      createdAt: new Date(),
    };

    const fallbackArtifact = params.artifact
      ? null
      : await buildWorkbookFallbackArtifact(
          attachmentRow,
          params.stepIndex,
          params.stepName,
          params.abortSignal,
        );

    const applied = params.applyPersistedOutput(
      { attachmentRow, outputAttachmentIds: [ref.attachmentId] },
      params.currentOutputIds,
    );

    return {
      ...applied,
      artifact: params.artifact ?? fallbackArtifact,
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
