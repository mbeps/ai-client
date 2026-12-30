import type { LanguageModel } from "ai";
import { z } from "zod";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import { generateStructuredObject } from "@/lib/chat/generate-structured-object";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import {
  compileWorkflowTemplate,
  resolveWorkflowTemplateValue,
} from "@/lib/workflows/compile-template";
import {
  compileRuleRegexes,
  evaluateDeterministicRules,
} from "@/lib/workflows/evaluate-if-condition";
import type { FilterExecutionResult } from "@/types/lib/workflows/execute-filter-node";
import type { FilterNodeData } from "@/types/workflows/workflow";

const MAX_FILTER_ITEMS = 500;
const LLM_BATCH_SIZE = 100;
const MAX_LLM_FILTER_BATCH_CHARS = 50_000;

const llmFilterResultSchema = z.object({
  matchingIndices: z.array(z.number().int()),
  reasoning: z.string(),
});

/**
 * Executes a `filter` DAG node in deterministic or batched LLM mode.
 */
export async function executeFilterNode(params: {
  data: FilterNodeData;
  context: Record<string, unknown>;
  model?: LanguageModel;
  abortSignal?: AbortSignal;
}): Promise<FilterExecutionResult> {
  const { data, context, model, abortSignal } = params;

  const resolved = resolveWorkflowTemplateValue(data.itemsTemplate, context);
  if (!Array.isArray(resolved)) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: `Filter itemsTemplate "${data.itemsTemplate}" must resolve to an array`,
    });
  }
  if (resolved.length > MAX_FILTER_ITEMS) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: `Filter node received ${resolved.length} items, exceeding the maximum of ${MAX_FILTER_ITEMS}`,
    });
  }

  const { items, excluded, reasoning } =
    data.evaluationMode === "deterministic"
      ? filterDeterministic(resolved, data, context)
      : await filterWithLlm(resolved, data, context, model, abortSignal);

  const activeHandles =
    items.length === 0 && data.continueWhenEmpty === false ? [] : ["main"];

  return {
    items,
    excluded,
    count: items.length,
    totalCount: resolved.length,
    reasoning,
    activeHandles,
  };
}

/** Evaluates filter rules deterministically against each item without invoking an LLM. */
function filterDeterministic(
  source: unknown[],
  data: FilterNodeData,
  context: Record<string, unknown>,
): { items: unknown[]; excluded: unknown[]; reasoning: string } {
  const items: unknown[] = [];
  const excluded: unknown[] = [];
  const compiledRegexes = compileRuleRegexes(data.rules);

  for (let index = 0; index < source.length; index += 1) {
    const item = source[index];
    const { matched } = evaluateDeterministicRules(
      data.rules,
      data.logic,
      {
        ...context,
        item,
        index,
      },
      compiledRegexes,
    );
    if (matched) {
      items.push(item);
    } else {
      excluded.push(item);
    }
  }

  return {
    items,
    excluded,
    reasoning: `Deterministic filter (${data.logic.toUpperCase()}): ${items.length}/${source.length} matched`,
  };
}

/** Groups items into bounded batches for LLM-based filter evaluation. */
function buildLlmBatches(
  source: unknown[],
): Array<{ offset: number; items: unknown[] }> {
  const batches: Array<{ offset: number; items: unknown[] }> = [];
  let offset = 0;
  while (offset < source.length) {
    const batch: unknown[] = [];
    let batchChars = 0;
    while (
      offset + batch.length < source.length &&
      batch.length < LLM_BATCH_SIZE
    ) {
      const nextItem = source[offset + batch.length];
      const nextChars = JSON.stringify(nextItem)?.length ?? 0;
      if (
        batch.length > 0 &&
        batchChars + nextChars > MAX_LLM_FILTER_BATCH_CHARS
      ) {
        break;
      }
      batch.push(nextItem);
      batchChars += nextChars;
    }
    batches.push({ offset, items: batch });
    offset += batch.length;
  }
  return batches;
}

/** Filters items using batched LLM evaluation against the configured prompt. */
async function filterWithLlm(
  source: unknown[],
  data: FilterNodeData,
  context: Record<string, unknown>,
  model?: LanguageModel,
  abortSignal?: AbortSignal,
): Promise<{ items: unknown[]; excluded: unknown[]; reasoning: string }> {
  if (!model) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: "No model configured for LLM filter evaluation",
    });
  }

  const compiledCriteria = compileWorkflowTemplate(
    data.llmFilterPrompt || "",
    context,
  );
  const matchedIndices = new Set<number>();
  const reasonings: string[] = [];

  for (const { offset, items: batch } of buildLlmBatches(source)) {
    const indexedBatch = batch.map((item, idx) => ({ index: idx, item }));

    const output = await generateStructuredObject({
      model,
      schema: llmFilterResultSchema,
      schemaName: "WorkflowFilterSelection",
      schemaDescription:
        "Indices of items in the provided batch that match the filter criteria",
      system:
        "You filter items against the given criteria. Return only the 0-based `matchingIndices` from the provided batch and concise `reasoning`.",
      prompt: `Criteria:\n${compiledCriteria}\n\nItems:\n${JSON.stringify(indexedBatch)}`,
      timeout: EXECUTION_TIMEOUTS.LLM_CLASSIFIER,
      ...(abortSignal ? { abortSignal } : {}),
    });

    for (const idx of output.matchingIndices) {
      if (Number.isInteger(idx) && idx >= 0 && idx < batch.length) {
        matchedIndices.add(offset + idx);
      }
    }
    if (output.reasoning) {
      reasonings.push(output.reasoning);
    }
  }

  const items: unknown[] = [];
  const excluded: unknown[] = [];
  for (let i = 0; i < source.length; i += 1) {
    if (matchedIndices.has(i)) {
      items.push(source[i]);
    } else {
      excluded.push(source[i]);
    }
  }

  return {
    items,
    excluded,
    reasoning:
      reasonings.length > 0
        ? reasonings.join(" | ")
        : `LLM filter: ${items.length}/${source.length} matched`,
  };
}
