import { buildSpreadsheetWorkbook } from "@/lib/artifacts/build-spreadsheet-workbook";
import { getLogger } from "@/lib/logger";
import type { ArtifactData } from "@/types/artifact/artifact-data";

const log = getLogger(["app", "artifacts", "download"]);

/**
 * Downloads a canvas artifact as a file matching its content type:
 * - Spreadsheet: exported as `.xlsx` workbook (dynamically loading `xlsx`)
 * - Markdown: exported as `.md` file
 * - HTML: exported as `.html` file
 * - Mermaid: exported as `.mmd` diagram
 * - UI: exported as `.ui.json` spec file
 *
 * @param artifact - The artifact data to export.
 * @author Maruf Bepary
 */
export async function downloadArtifact(artifact: ArtifactData): Promise<void> {
  if (typeof window === "undefined" || !artifact) return;

  const title = artifact.title || "artifact";
  const safeTitle = title.replace(/[^a-z0-9_-]/gi, "_").toLowerCase();

  if (artifact.type === "spreadsheet") {
    try {
      const xlsx = await import("xlsx");
      const workbook = buildSpreadsheetWorkbook(xlsx, artifact.content);
      xlsx.writeFile(workbook, `${safeTitle}.xlsx`);
    } catch (err) {
      log.error("Failed to export spreadsheet artifact as XLSX", { err });
    }
    return;
  }

  // Text-based artifact exports (markdown, html, mermaid, ui, plain text)
  const extension =
    artifact.type === "markdown"
      ? "md"
      : artifact.type === "html"
        ? "html"
        : artifact.type === "mermaid"
          ? "mmd"
          : artifact.type === "ui"
            ? "ui.json"
            : "txt";

  const mimeType =
    artifact.type === "html"
      ? "text/html;charset=utf-8"
      : artifact.type === "ui"
        ? "application/json;charset=utf-8"
        : "text/plain;charset=utf-8";

  const blob = new Blob([artifact.content], { type: mimeType });
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = `${safeTitle}.${extension}`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.URL.revokeObjectURL(objectUrl);
}
