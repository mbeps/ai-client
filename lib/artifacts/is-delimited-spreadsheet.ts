/** Identifies stored delimited spreadsheets without changing the upload allowlist. */
export function isDelimitedSpreadsheet(ext: string, mime: string): boolean {
  if (ext === ".csv" || ext === ".tsv") return true;
  const mediaType = mime.split(";")[0].trim();
  return mediaType.includes("csv") || mediaType === "text/tab-separated-values";
}
