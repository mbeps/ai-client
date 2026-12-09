/**
 * Normalises a file path to prevent directory traversal or relative path escapes.
 *
 * @param rawPath - Target raw path
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function normaliseScratchpadPath(rawPath: string): string {
  const segments = rawPath
    .replace(/\0/g, "")
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((seg) => seg !== "" && seg !== "." && seg !== "..");
  return segments.join("/") || "note.txt";
}
