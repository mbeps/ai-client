/**
 * Triggers a browser download of a UTF-8 text payload with the given MIME type.
 *
 * @param filename - Suggested filename for the downloaded file.
 * @param content - Text content to download.
 * @param mimeType - MIME type for the generated Blob.
 */
export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Triggers a browser download of a JSON-serializable object as a formatted `.json` file.
 *
 * @param filename - Suggested filename for the downloaded file.
 * @param content - JSON-serializable payload to download.
 */
export function downloadJson(filename: string, content: object): void {
  downloadTextFile(
    filename,
    JSON.stringify(content, null, 2),
    "application/json",
  );
}

/**
 * Builds a filesystem-safe export filename from a prefix, optional label, and extension.
 * Lowercases, replaces non-alphanumeric characters with hyphens, collapses repeats,
 * and caps the label segment at 48 characters.
 *
 * @param prefix - Entity or export prefix (e.g. `"chat"`, `"ai-client-export"`).
 * @param label - Optional human-readable label (e.g. chat title or date stamp).
 * @param extension - File extension without leading dot (defaults to `"json"`).
 * @returns Sanitized filename ending with `.<extension>`.
 */
export function sanitizeExportFilename(
  prefix: string,
  label?: string,
  extension = "json",
): string {
  const cleanPrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const cleanLabel = label
    ? label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48)
        .replace(/-+$/g, "")
    : "";

  const base = cleanLabel
    ? `${cleanPrefix || "export"}-${cleanLabel}`
    : cleanPrefix || "export";
  return `${base}.${extension}`;
}
