import { eq, sql } from "drizzle-orm";
import * as XLSX from "xlsx";
import { db } from "@/drizzle/db";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";
import { buildSpreadsheetWorkbook } from "@/lib/artifacts/build-spreadsheet-workbook";
import { persistToolFile } from "@/lib/attachments/persist-tool-file";
import {
  EXTENSION_MIME_MAP,
  getExtension,
} from "@/lib/chat/downloads/download-type-inference";
import { InvalidArtifactFormatError } from "@/lib/error/invalid-artifact-format-error";
import { getLogger } from "@/lib/logger";
import { sanitiseFilename } from "@/lib/utils/sanitise-filename";
import type { AttachmentRow } from "@/lib/workflows/build-file-context";

const log = getLogger(["app", "workflows", "artifact"]);

/** Discriminated input for workflow artifact persistence. */
export type PersistArtifactInput =
  | {
      kind: "artifact";
      artifact: Record<string, unknown>;
      stepIndex: number;
    }
  | {
      kind: "download";
      fileContent: string;
      filename: string;
      stepIndex: number;
    };

/** Result of a successful artifact persistence operation. */
export type PersistArtifactResult = {
  outputAttachmentIds: string[];
  attachmentRow: AttachmentRow;
};

const TEXT_ARTIFACT_CONFIG: Record<string, { ext: string; mimeType: string }> =
  {
    markdown: { ext: "md", mimeType: "text/markdown" },
    html: { ext: "html", mimeType: "text/html" },
    mermaid: { ext: "mmd", mimeType: "text/plain" },
    ui: { ext: "ui.json", mimeType: "application/json" },
  };

function inferMimeTypeFromFilename(filename: string): string {
  const ext = getExtension(filename);
  return (ext && EXTENSION_MIME_MAP[ext]) || "application/octet-stream";
}

function buildSpreadsheetBuffer(artifactContent: string): Buffer {
  const workbook = buildSpreadsheetWorkbook(XLSX, artifactContent);

  if (workbook.SheetNames.length === 0) {
    throw new InvalidArtifactFormatError(
      "Spreadsheet artifact contains no valid sheets or recognizable data structure",
    );
  }

  return Buffer.from(
    XLSX.write(workbook, {
      type: "array",
      bookType: "xlsx",
    }) as ArrayBuffer,
  );
}

function resolveArtifactPayload(input: PersistArtifactInput): {
  fileBuffer: Buffer;
  outputName: string;
  mimeType: string;
} | null {
  if (input.kind === "download") {
    const fileBuffer = Buffer.from(input.fileContent, "base64");
    const outputName = input.filename
      ? sanitiseFilename(input.filename)
      : `step-${input.stepIndex + 1}-output.xlsx`;
    return {
      fileBuffer,
      outputName,
      mimeType: inferMimeTypeFromFilename(outputName),
    };
  }

  const artifactType =
    (input.artifact.type as string | undefined)?.toLowerCase() ?? "";
  const artifactContent = (input.artifact.content as string | undefined) ?? "";
  if (!artifactContent) return null;

  if (artifactType === "spreadsheet") {
    return {
      fileBuffer: buildSpreadsheetBuffer(artifactContent),
      outputName: `step-${input.stepIndex + 1}-output.xlsx`,
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }

  const textConfig = TEXT_ARTIFACT_CONFIG[artifactType];
  if (textConfig) {
    return {
      fileBuffer: Buffer.from(artifactContent, "utf-8"),
      outputName: `step-${input.stepIndex + 1}-output.${textConfig.ext}`,
      mimeType: textConfig.mimeType,
    };
  }

  return null;
}

/**
 * Persists a workflow node output artifact or download file to S3 and records an attachment linked to `workflow_run`.
 */
export async function persistWorkflowArtifact(
  input: PersistArtifactInput,
  userId: string,
  runId: string,
): Promise<PersistArtifactResult | null> {
  try {
    const payload = resolveArtifactPayload(input);
    if (!payload) return null;

    const { fileBuffer, outputName, mimeType } = payload;
    const persisted = await persistToolFile({
      userId,
      owner: { kind: "workflow", runId },
      fileBuffer,
      filename: outputName,
      mimeType,
      s3Prefix: "workflow-outputs",
    });
    if (!persisted.ok) return null;

    const outputAttachmentId = persisted.attachmentRow.id;

    await db
      .update(workflowRun)
      .set({
        outputAttachmentIds: sql`array_append(output_attachment_ids, ${outputAttachmentId})`,
      })
      .where(eq(workflowRun.id, runId));

    log.info("Persisted {kind} output for workflow run {runId}", {
      kind: input.kind,
      runId,
      stepIndex: input.stepIndex,
      outputAttachmentId,
      outputName: persisted.attachmentRow.name,
    });

    return {
      outputAttachmentIds: [outputAttachmentId],
      attachmentRow: persisted.attachmentRow,
    };
  } catch (err) {
    if (err instanceof InvalidArtifactFormatError) {
      throw err;
    }
    log.warn(
      "Failed to persist {kind} output for workflow run {runId}: {error}",
      {
        kind: input.kind,
        runId,
        stepIndex: input.stepIndex,
        error: err instanceof Error ? err.message : String(err),
      },
    );
    return null;
  }
}
