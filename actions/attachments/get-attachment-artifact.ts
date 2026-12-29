"use server";

import * as xlsx from "xlsx";
import { isDelimitedSpreadsheet } from "@/lib/artifacts/is-delimited-spreadsheet";
import { normaliseDelimitedSheet } from "@/lib/artifacts/normalise-delimited-sheet";
import { requireUserAttachment } from "@/lib/attachments/attachment-auth";
import { getExtension } from "@/lib/attachments/get-extension";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { fenceBlock } from "@/lib/skills/fence-block";
import { downloadObject } from "@/lib/storage/download-object";
import {
  assertZipBufferWithinBounds,
  MAX_ZIP_ENTRIES,
} from "@/lib/utils/zip-bounds";
import type { ArtifactSheet } from "@/types/artifact/artifact-sheet";

const SPREADSHEET_EXTS = new Set([
  ".xlsx",
  ".xlsm",
  ".xls",
  ".csv",
  ".tsv",
  ".ods",
]);

const HTML_EXTS = new Set([".html", ".htm"]);

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);

const BINARY_EXTS = new Set([
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".bin",
  ".exe",
  ".svg",
]);

const CODE_OR_JSON_EXTS = new Set([
  ".json",
  ".jsonl",
  ".js",
  ".ts",
  ".py",
  ".sql",
]);

/**
 * Checks if the file extension or MIME type represents a spreadsheet or CSV.
 *
 * @param ext - Normalized file extension including leading dot
 * @param mime - MIME type string
 * @returns True if the file is a tabular/spreadsheet format
 * @author Maruf Bepary
 */
function isSpreadsheetFile(ext: string, mime: string): boolean {
  if (SPREADSHEET_EXTS.has(ext)) {
    return true;
  }
  return (
    mime.includes("spreadsheet") ||
    mime.includes("excel") ||
    mime.includes("csv")
  );
}

const MAX_SPREADSHEET_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;

/**
 * Parses binary spreadsheet buffer into JSON artifact representation.
 *
 * @param buffer - File content buffer
 * @param isDelimited - Whether the attachment metadata identifies CSV or TSV
 * @returns Serialized JSON string containing sheet data
 * @author Maruf Bepary
 */
function parseSpreadsheetContent(buffer: Buffer, isDelimited: boolean): string {
  assertZipBufferWithinBounds(buffer, {
    maxEntries: MAX_ZIP_ENTRIES,
    maxUncompressedBytes: MAX_SPREADSHEET_UNCOMPRESSED_BYTES,
  });

  try {
    const wb = xlsx.read(buffer, {
      type: "buffer",
      sheetRows: 500,
      cellFormula: false,
      cellHTML: false,
    });
    const sheets: ArtifactSheet[] = wb.SheetNames.slice(0, 20).map((name) => {
      const sheet = wb.Sheets[name];
      if (isDelimited) normaliseDelimitedSheet(wb, sheet);
      const rawData = xlsx.utils.sheet_to_json(sheet, {
        header: 1,
      }) as ArtifactSheet["data"];
      return {
        name,
        data: rawData
          .slice(0, 500)
          .map((row) => (Array.isArray(row) ? row.slice(0, 100) : [])),
      };
    });

    return JSON.stringify({ sheets });
  } catch {
    throw new AppException({
      code: ERROR_CODE.INVALID_ARTIFACT_FORMAT,
      message: "Failed to parse spreadsheet attachment",
    });
  }
}

/**
 * Determines whether a file represents HTML content based on extension or MIME type.
 *
 * @param ext - Normalized file extension
 * @param mime - MIME type string
 * @returns True if HTML
 * @author Maruf Bepary
 */
function isHtmlFile(ext: string, mime: string): boolean {
  return HTML_EXTS.has(ext) || mime.includes("html");
}

/**
 * Determines whether a file represents Mermaid diagram markup.
 *
 * @param ext - Normalized file extension
 * @param mime - MIME type string
 * @returns True if Mermaid diagram
 * @author Maruf Bepary
 */
function isMermaidFile(ext: string, mime: string): boolean {
  return ext === ".mmd" || mime.includes("mermaid");
}

/**
 * Determines whether a file is an image based on MIME type prefix or extension.
 *
 * @param ext - Normalized file extension
 * @param mime - MIME type string
 * @returns True if image
 * @author Maruf Bepary
 */
function isImageFile(ext: string, mime: string): boolean {
  return mime.startsWith("image/") || IMAGE_EXTS.has(ext);
}

/**
 * Resolves a normalized image MIME type.
 *
 * @param ext - Normalized file extension
 * @param mime - MIME type string
 * @returns Valid image MIME string
 * @author Maruf Bepary
 */
function resolveImageMime(ext: string, mime: string): string {
  if (mime.startsWith("image/")) {
    return mime;
  }
  if (ext === ".jpg") {
    return "image/jpeg";
  }
  return `image/${ext.replace(".", "")}`;
}

/**
 * Formats image buffer into an inline base64 markdown preview.
 *
 * @param name - Display name of the image
 * @param ext - Normalized file extension
 * @param mime - MIME type string
 * @param buffer - Raw image buffer
 * @returns Markdown image data URL string
 * @author Maruf Bepary
 */
function formatImageArtifactContent(
  name: string,
  ext: string,
  mime: string,
  buffer: Buffer,
): string {
  const effectiveMime = resolveImageMime(ext, mime);
  const safeAlt = name.replace(/[[\]\\]/g, "\\$&");
  return `![${safeAlt}](data:${effectiveMime};base64,${buffer.toString("base64")})`;
}

/**
 * Checks if a file is an un-renderable binary file (PDF, archive, audio, video).
 *
 * @param ext - Normalized file extension
 * @param mime - MIME type string
 * @returns True if binary
 * @author Maruf Bepary
 */
function isBinaryFile(ext: string, mime: string): boolean {
  if (
    BINARY_EXTS.has(ext) ||
    mime === "application/pdf" ||
    mime === "image/svg+xml" ||
    mime.includes("svg")
  ) {
    return true;
  }
  if (mime.startsWith("audio/") || mime.startsWith("video/")) {
    return true;
  }
  return mime.includes("archive") || mime.includes("zip");
}

/**
 * Formats fallback markdown notice for binary files.
 *
 * @param name - File display name
 * @param ext - Normalized file extension
 * @returns Markdown advisory message
 * @author Maruf Bepary
 */
function formatBinaryArtifactContent(name: string, ext: string): string {
  const fileType = ext.replace(".", "").toUpperCase() || "binary";
  return `### ${name}\n\n*Binary preview is not supported for this file type (${fileType}). Please use the download link in the Files section below.*`;
}

const MAX_TEXT_PREVIEW_CHARS = 200_000;

/**
 * Formats text buffer into code block or raw text artifact content.
 *
 * @param ext - Normalized file extension
 * @param mime - MIME type string
 * @param buffer - Raw text buffer
 * @returns Formatted markdown string
 * @author Maruf Bepary
 */
function formatTextArtifactContent(
  ext: string,
  mime: string,
  buffer: Buffer,
): string {
  const textContent = buffer.toString("utf-8").slice(0, MAX_TEXT_PREVIEW_CHARS);
  const isCodeOrJson = CODE_OR_JSON_EXTS.has(ext) || mime.includes("json");

  if (isCodeOrJson) {
    return fenceBlock(textContent, ext.replace(".", ""));
  }

  return textContent;
}

/**
 * Downloads an attachment from storage on the server and builds a normalised
 * ArtifactData object according to file format and MIME type:
 * - Spreadsheets (.xlsx, .csv, etc.) -> parsed into sheets JSON structure
 * - HTML files (.html) -> HTML preview artifact
 * - Mermaid diagrams (.mmd) -> Mermaid diagram artifact
 * - Markdown, text, and structured code (.md, .txt, .json, etc.) -> Markdown preview artifact
 *
 * Used by step-by-step automation previews and canvas viewers to safely
 * load server-side attachments without client-side CORS or S3 issues.
 *
 * @param id - UUID of the attachment to retrieve; must belong to authenticated user.
 * @returns Result wrapping normalised ArtifactData object for rendering in ArtifactPanel.
 * @author Maruf Bepary
 */
export const getAttachmentArtifact = defineAction(async (id: string) => {
  const session = await requireSession();
  const authorized = await requireUserAttachment(session.user.id, id);
  if (!authorized.ok) return authorized;
  const { attachment: row } = authorized.value;
  try {
    const ext = getExtension(row.name);
    const mime = (row.mimeType || "").toLowerCase();

    if (isBinaryFile(ext, mime)) {
      return ok({
        id: row.id,
        type: "markdown" as const,
        title: row.name,
        content: formatBinaryArtifactContent(row.name, ext),
      });
    }

    const buffer = await downloadObject(row.key, {
      maxBytes: 10 * 1024 * 1024,
    });

    // Check `.ui.json` before generic JSON handling so saved UI artifacts render interactively.
    if (row.name.toLowerCase().endsWith(".ui.json")) {
      return ok({
        id: row.id,
        type: "ui" as const,
        title: row.name,
        content: buffer.toString("utf-8"),
      });
    }

    if (isSpreadsheetFile(ext, mime)) {
      return ok({
        id: row.id,
        type: "spreadsheet" as const,
        title: row.name,
        content: parseSpreadsheetContent(
          buffer,
          isDelimitedSpreadsheet(ext, mime),
        ),
      });
    }

    if (isHtmlFile(ext, mime)) {
      return ok({
        id: row.id,
        type: "html" as const,
        title: row.name,
        content: buffer.toString("utf-8"),
      });
    }

    if (isMermaidFile(ext, mime)) {
      return ok({
        id: row.id,
        type: "mermaid" as const,
        title: row.name,
        content: buffer.toString("utf-8"),
      });
    }

    if (isImageFile(ext, mime)) {
      return ok({
        id: row.id,
        type: "markdown" as const,
        title: row.name,
        content: formatImageArtifactContent(row.name, ext, mime, buffer),
      });
    }

    return ok({
      id: row.id,
      type: "markdown" as const,
      title: row.name,
      content: formatTextArtifactContent(ext, mime, buffer),
    });
  } catch (err) {
    if (err instanceof AppException) {
      const { code } = err.error;
      if (code === ERROR_CODE.FILE_TOO_LARGE) {
        return fail({
          code,
          message: "Attachment exceeds the preview size limit",
        });
      }
      if (
        code === ERROR_CODE.INVALID_ARTIFACT_FORMAT ||
        code === ERROR_CODE.INVALID_INPUT
      ) {
        return fail({ code, message: err.error.message });
      }
    }
    if ((err as { name?: string } | null)?.name === "NoSuchKey") {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Attachment file not found",
      });
    }
    throw err;
  }
});
