import type {
  GuardKbContextBudgetParams,
  GuardKbContextBudgetResult,
} from "@/types/lib/rag/guard-kb-context-budget";

/**
 * Evaluates whether reading a full document or chunk slice will stay within
 * 75% of the model's total context window to avoid context blowout.
 *
 * When the document exceeds the usable budget (`floor(contextWindow * 0.75) - usedTokens`),
 * this guard rejects full document reads (`safeToRead: false`) and returns the document's
 * structural `tableOfContents` as an outline fallback. This guides the subagent to read
 * targeted `[chunkStartIndex, chunkEndIndex]` slices instead of consuming the whole window.
 *
 * @param params - Document stats, model context limit, used tokens, and slice range
 * @returns Object with safeToRead boolean, estimated tokens, and outlineFallback if blocked
 * @author Maruf Bepary
 */
export function guardKbContextBudget(
  params: GuardKbContextBudgetParams,
): GuardKbContextBudgetResult {
  const {
    targetDoc,
    modelContextWindow = 16_384,
    usedTokens,
    chunkStartIndex,
    chunkEndIndex,
  } = params;

  const totalAllowed = Math.floor(modelContextWindow * 0.75);
  const usableBudget = totalAllowed - usedTokens;

  const isSliceRequested =
    chunkStartIndex !== undefined || chunkEndIndex !== undefined;

  let estimatedSliceTokens: number;

  if (isSliceRequested) {
    const startIndex = Math.max(0, chunkStartIndex ?? 0);
    const maxIndex = Math.max(0, targetDoc.chunkCount - 1);
    const endIndex = Math.min(maxIndex, chunkEndIndex ?? maxIndex);
    const sliceLength = Math.max(0, endIndex - startIndex + 1);

    const tokensPerChunk =
      targetDoc.tokenCount / Math.max(1, targetDoc.chunkCount);
    estimatedSliceTokens = Math.ceil(tokensPerChunk * sliceLength);
  } else {
    estimatedSliceTokens = targetDoc.tokenCount;
  }

  const safeToRead = estimatedSliceTokens <= usableBudget && usableBudget >= 0;

  return {
    safeToRead,
    estimatedSliceTokens,
    usableBudget,
    ...(safeToRead ? {} : { outlineFallback: targetDoc.tableOfContents }),
  };
}
