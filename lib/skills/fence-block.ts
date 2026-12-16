/**
 * Wraps content in a Markdown code fence that the content cannot escape from.
 *
 * @param content - Text content
 * @param language - Target language
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function fenceBlock(content: string, language?: string): string {
  let longestRun = 0;
  let currentRun = 0;
  for (let i = 0; i < content.length; i += 1) {
    if (content.charCodeAt(i) === 96) {
      currentRun += 1;
      if (currentRun > longestRun) longestRun = currentRun;
    } else {
      currentRun = 0;
    }
  }
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  // A trailing newline stops a content run from merging with the closing fence.
  return `${fence}${language ?? ""}\n${content}\n${fence}`;
}
