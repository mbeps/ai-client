import type { LanguageModel } from "ai";
import { z } from "zod";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import { generateStructuredObject } from "@/lib/chat/generate-structured-object";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { compileWorkflowTemplate } from "@/lib/workflows/compile-template";
import type {
  IfConditionNodeData,
  IfConditionRule,
} from "@/types/workflows/workflow";

const llmConditionResultSchema = z.object({
  result: z.boolean(),
  reasoning: z.string(),
});

const MAX_REGEX_PATTERN_LENGTH = 200;
const MAX_REGEX_INPUT_LENGTH = 10_000;
const BACKREF_RE = /\\(?:[1-9]|k<)/;
const QUANTIFIER_CHARS = new Set(["+", "*", "?", "{"]);

/** Rejects regex patterns that risk catastrophic backtracking or invalid syntax. */
function isSafeRegexPattern(pattern: string): boolean {
  if (pattern.length > MAX_REGEX_PATTERN_LENGTH) return false;
  if (BACKREF_RE.test(pattern)) return false;

  let inCharClass = false;
  const groupStack: Array<{ hasQuantifier: boolean; hasAlternation: boolean }> =
    [];

  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (inCharClass) {
      if (ch === "]") inCharClass = false;
      continue;
    }
    if (ch === "[") {
      inCharClass = true;
      continue;
    }
    if (ch === "(") {
      if (groupStack.length >= 1) return false;
      groupStack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === ")") {
      const closed = groupStack.pop();
      if (!closed) continue;
      const next = pattern[i + 1];
      const isQuantified = next !== undefined && QUANTIFIER_CHARS.has(next);
      if (isQuantified && (closed.hasQuantifier || closed.hasAlternation)) {
        return false;
      }
      continue;
    }
    const top = groupStack[groupStack.length - 1];
    if (top) {
      if (ch === "|") top.hasAlternation = true;
      else if (QUANTIFIER_CHARS.has(ch)) top.hasQuantifier = true;
    }
  }
  return true;
}

/**
 * Precompiles safe regex rules once so repeated evaluations across items reuse
 * the same `RegExp` instances. Unsafe patterns map to `null`; invalid syntax
 * throws `AppException` so misconfigured rules fail loudly instead of silently
 * taking the false branch.
 */
export function compileRuleRegexes(
  rules: IfConditionRule[],
): Map<string, RegExp | null> {
  const map = new Map<string, RegExp | null>();
  for (const rule of rules) {
    if (rule.operator !== "regex") continue;
    const pattern = rule.rightValue ?? "";
    if (!isSafeRegexPattern(pattern)) {
      map.set(rule.id, null);
      continue;
    }
    try {
      map.set(rule.id, new RegExp(pattern));
    } catch (err) {
      throw new AppException({
        code: ERROR_CODE.INVALID_INPUT,
        message: `Invalid regex pattern "${pattern}": ${String(err)}`,
      });
    }
  }
  return map;
}

/** Evaluates a single condition rule against the compiled left/right operands. */
function evaluateSingleRule(
  rule: IfConditionRule,
  context: Record<string, unknown>,
  compiledRegexes: Map<string, RegExp | null>,
): boolean {
  const left = compileWorkflowTemplate(rule.leftTemplate, context);
  const right = rule.rightValue ?? "";

  switch (rule.operator) {
    case "equals":
      return left === right;
    case "not_equals":
      return left !== right;
    case "contains":
      return left.includes(right);
    case "not_contains":
      return !left.includes(right);
    case "starts_with":
      return left.startsWith(right);
    case "ends_with":
      return left.endsWith(right);
    case "regex": {
      if (left.length > MAX_REGEX_INPUT_LENGTH) return false;
      const compiled = compiledRegexes.get(rule.id);
      return compiled ? compiled.test(left) : false;
    }
    case "gt": {
      if (!left.trim() || !right.trim()) return false;
      const lNum = Number(left);
      const rNum = Number(right);
      return Number.isFinite(lNum) && Number.isFinite(rNum) && lNum > rNum;
    }
    case "lt": {
      if (!left.trim() || !right.trim()) return false;
      const lNum = Number(left);
      const rNum = Number(right);
      return Number.isFinite(lNum) && Number.isFinite(rNum) && lNum < rNum;
    }
    case "is_empty":
      return left.trim().length === 0;
    case "is_not_empty":
      return left.trim().length > 0;
  }
}

/**
 * Evaluates deterministic rule conditions using AND or OR combination semantics.
 */
export function evaluateDeterministicRules(
  rules: IfConditionRule[],
  logic: "and" | "or",
  context: Record<string, unknown>,
  compiledRegexes?: Map<string, RegExp | null>,
): { matched: boolean; summary: string } {
  if (rules.length === 0) {
    return {
      matched: false,
      summary: "No deterministic rules configured (0/0)",
    };
  }

  const regexes = compiledRegexes ?? compileRuleRegexes(rules);
  let passedCount = 0;
  for (const rule of rules) {
    if (evaluateSingleRule(rule, context, regexes)) {
      passedCount += 1;
    }
  }

  const matched =
    logic === "and" ? passedCount === rules.length : passedCount > 0;
  return {
    matched,
    summary: `Deterministic rules (${logic.toUpperCase()}): ${passedCount}/${rules.length} matched`,
  };
}

/**
 * Evaluates an `if_condition` DAG node in deterministic, LLM, or hybrid mode.
 */
export async function evaluateIfConditionNode(params: {
  data: IfConditionNodeData;
  context: Record<string, unknown>;
  model?: LanguageModel;
  abortSignal?: AbortSignal;
}): Promise<{ branch: "true" | "false"; reasoning: string }> {
  const { data, context, model, abortSignal } = params;

  if (data.evaluationMode === "deterministic") {
    const det = evaluateDeterministicRules(data.rules, data.logic, context);
    return {
      branch: det.matched ? "true" : "false",
      reasoning: det.summary,
    };
  }

  let detSummary = "";
  if (data.evaluationMode === "hybrid") {
    const det = evaluateDeterministicRules(data.rules, data.logic, context);
    detSummary = det.summary;
    if (data.logic === "and" && !det.matched) {
      return {
        branch: "false",
        reasoning: `${det.summary} (short-circuited AND)`,
      };
    }
    if (data.logic === "or" && det.matched) {
      return {
        branch: "true",
        reasoning: `${det.summary} (short-circuited OR)`,
      };
    }
  }

  if (!model) {
    throw new Error("No model configured for LLM condition evaluation");
  }

  const compiledPrompt = compileWorkflowTemplate(
    data.llmConditionPrompt || "",
    context,
  );

  const output = await generateStructuredObject({
    model,
    schema: llmConditionResultSchema,
    schemaName: "WorkflowConditionDecision",
    schemaDescription: "Boolean branch evaluation for workflow condition node",
    system:
      "You evaluate a workflow condition and return whether it is true or false with concise reasoning.",
    prompt: compiledPrompt,
    timeout: EXECUTION_TIMEOUTS.LLM_CLASSIFIER,
    ...(abortSignal ? { abortSignal } : {}),
  });

  const reasoning = detSummary
    ? `${detSummary}; LLM: ${output.reasoning}`
    : output.reasoning;

  return {
    branch: output.result ? "true" : "false",
    reasoning,
  };
}
