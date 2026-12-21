/** Whether completed tool work needs a text synthesis pass. */
export function needsFallbackSynthesis(
  aborted: boolean,
  accumulatedText: string,
  completedToolsCount: number,
): boolean {
  return (
    !aborted && accumulatedText.trim().length === 0 && completedToolsCount > 0
  );
}
