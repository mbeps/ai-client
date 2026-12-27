/**
 * Checks whether attachment metadata identifies a CSV or TSV file.
 *
 * @param ext - File extension, including its leading dot.
 * @param mime - MIME type, optionally followed by parameters.
 * @returns True for `.csv` or `.tsv` extensions, MIME types containing `csv`,
 *   or the `text/tab-separated-values` media type.
 */
export function isDelimitedSpreadsheet(ext: string, mime: string): boolean {
  if (ext === ".csv" || ext === ".tsv") return true;
  const mediaType = mime.split(";")[0].trim();
  return mediaType.includes("csv") || mediaType === "text/tab-separated-values";
}
