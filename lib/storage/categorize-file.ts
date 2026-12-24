import {
  ALLOWED_DOCUMENT_TYPES,
  ALLOWED_IMAGE_TYPES,
  ALLOWED_SPREADSHEET_TYPES,
  SPREADSHEET_EXTENSIONS,
} from "@/config/attachments";
import type { StorageFileCategory } from "@/types/settings/storage-stats";

function getLowerExtension(name?: string): string {
  if (!name) return "";
  const dotIndex = name.lastIndexOf(".");
  return dotIndex >= 0 ? name.slice(dotIndex).toLowerCase() : "";
}

/**
 * Maps a file's MIME type (and optional filename extension) to a display category
 * for storage breakdowns and filtering.
 */
export function categorizeStorageFile(
  mimeType: string,
  name?: string,
): StorageFileCategory {
  const normalized = mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
  if (normalized === "application/pdf") return "pdf";
  if (ALLOWED_IMAGE_TYPES.has(normalized) || normalized.startsWith("image/")) {
    return "image";
  }
  const ext = getLowerExtension(name);
  if (
    ALLOWED_SPREADSHEET_TYPES.has(normalized) ||
    SPREADSHEET_EXTENSIONS.has(ext)
  ) {
    return "spreadsheet";
  }
  if (
    ALLOWED_DOCUMENT_TYPES.has(normalized) ||
    normalized.startsWith("text/") ||
    ext === ".md" ||
    ext === ".txt"
  ) {
    return "document";
  }
  return "other";
}
