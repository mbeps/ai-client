const INTERRUPTION_MESSAGE = "Tool execution was interrupted";

/**
 * Returns whether a tool part state represents an unfinished nested invocation.
 */
function isUnfinishedPart(part: Record<string, unknown>): boolean {
  const partType = typeof part.type === "string" ? part.type : "";
  if (partType !== "dynamic-tool" && !partType.startsWith("tool-")) {
    return false;
  }
  const state = typeof part.state === "string" ? part.state : "";
  return (
    state === "input-streaming" ||
    state === "input-available" ||
    state === "approval-requested" ||
    state === "approval-responded"
  );
}

/**
 * Normalizes an unfinished `delegate_task` result into a terminal interrupted
 * snapshot while preserving bounded partial evidence and never synthesizing success.
 */
export function interruptSubagentResult(
  result: unknown,
): Record<string, unknown> & { interrupted: true; error: string } {
  const base =
    result && typeof result === "object" && !Array.isArray(result)
      ? ({ ...(result as Record<string, unknown>) } as Record<string, unknown>)
      : {};

  if (Array.isArray(base.parts)) {
    base.parts = base.parts.map((rawPart) => {
      if (!rawPart || typeof rawPart !== "object" || Array.isArray(rawPart)) {
        return rawPart;
      }
      const part = rawPart as Record<string, unknown>;
      if (part.type === "text" || part.type === "reasoning") {
        if (part.state === "streaming") {
          return { ...part, state: "done" };
        }
        return part;
      }
      if (isUnfinishedPart(part)) {
        return {
          ...part,
          state: "output-error",
          errorText:
            typeof part.errorText === "string" && part.errorText
              ? part.errorText
              : INTERRUPTION_MESSAGE,
        };
      }
      return part;
    });
  }

  return {
    ...base,
    interrupted: true,
    error:
      typeof base.error === "string" && base.error
        ? base.error
        : INTERRUPTION_MESSAGE,
  };
}
