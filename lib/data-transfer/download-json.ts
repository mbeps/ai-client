/**
 * Triggers a browser download of a JSON-serializable object as a formatted `.json` file.
 *
 * @param filename - Suggested filename for the downloaded file.
 * @param content - JSON-serializable payload to download.
 */
export function downloadJson(filename: string, content: object): void {
  const blob = new Blob([JSON.stringify(content, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Builds a filesystem-safe `.json` export filename from a prefix and optional label.
 * Lowercases, replaces non-alphanumeric characters with hyphens, collapses repeats,
 * and caps the label segment at 48 characters.
 *
 * @param prefix - Entity or export prefix (e.g. `"chat"`, `"ai-client-export"`).
 * @param label - Optional human-readable label (e.g. chat title or date stamp).
 * @returns Sanitized filename ending with `.json`.
 */
export function sanitizeExportFilename(prefix: string, label?: string): string {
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

  if (!cleanLabel) {
    return `${cleanPrefix || "export"}.json`;
  }
  return `${cleanPrefix || "export"}-${cleanLabel}.json`;
}
