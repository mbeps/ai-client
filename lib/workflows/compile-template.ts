import { NonRetriableError } from "inngest";

const FORBIDDEN_PATH_SEGMENTS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

const PATH_SEGMENT_RE = /[^.[\]]+|\[(?:'([^']*)'|"([^"]*)"|([^'"\]]+))\]/g;

/** Parses dot and bracket (single/double-quoted or unquoted) segments; returns null on malformed syntax. */
function parsePathSegments(rawPath: string): string[] | null {
  const segments: string[] = [];
  let lastIndex = 0;

  for (const match of rawPath.matchAll(PATH_SEGMENT_RE)) {
    const gap = rawPath.slice(lastIndex, match.index);
    if (gap !== "" && gap !== ".") return null;
    const segment = match[1] ?? match[2] ?? match[3] ?? match[0];
    if (segment) segments.push(segment);
    lastIndex = match.index + match[0].length;
  }

  const trailing = rawPath.slice(lastIndex);
  if (trailing !== "" && trailing !== ".") return null;
  return segments;
}

/** Resolves a dot/bracket property path against a template context object. */
function resolvePath(
  context: Record<string, unknown>,
  rawPath: string,
): unknown {
  const segments = parsePathSegments(rawPath);
  if (!segments) return undefined;
  let current: unknown = context;

  for (const segment of segments) {
    if (FORBIDDEN_PATH_SEGMENTS.has(segment)) {
      return undefined;
    }
    if (
      current === null ||
      current === undefined ||
      typeof current !== "object"
    ) {
      return undefined;
    }
    if (!Object.prototype.hasOwnProperty.call(current, segment)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }

  return current;
}

/** Formats a resolved template value as JSON or a plain string for interpolation. */
function formatInterpolatedValue(value: unknown, asJson: boolean): string {
  if (value === undefined || value === null) {
    return "";
  }
  if (asJson) {
    return JSON.stringify(value, null, 2);
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value);
}

/**
 * Resolves a single mustache expression (e.g. `{{step1.items}}` or `step1.items`)
 * to its raw value in `context` without stringifying, with a JSON-parse fallback
 * when the resolved value is a JSON-encoded array string.
 */
export function resolveWorkflowTemplateValue(
  expr: string,
  context: Record<string, unknown>,
): unknown {
  const trimmed = expr.trim();
  if (!trimmed) return undefined;

  const unwrapped =
    trimmed.startsWith("{{") && trimmed.endsWith("}}")
      ? trimmed.slice(2, -2).trim()
      : trimmed;
  if (!unwrapped) return undefined;

  const resolved = resolvePath(context, unwrapped);
  if (typeof resolved === "string") {
    const candidate = resolved.trim();
    if (candidate.startsWith("[") && candidate.endsWith("]")) {
      try {
        return JSON.parse(candidate) as unknown;
      } catch {
        return resolved;
      }
    }
  }

  return resolved;
}

/**
 * Compiles `{{variableName.path}}` and `{{json variableName.path}}` expressions against workflow context.
 * Throws `NonRetriableError` on unclosed or empty mustache tags.
 */
export function compileWorkflowTemplate(
  template: string,
  context: Record<string, unknown>,
): string {
  if (!template) return "";

  let output = "";
  let cursor = 0;

  while (cursor < template.length) {
    const openIdx = template.indexOf("{{", cursor);
    if (openIdx === -1) {
      output += template.slice(cursor);
      break;
    }

    output += template.slice(cursor, openIdx);
    const closeIdx = template.indexOf("}}", openIdx + 2);
    if (closeIdx === -1) {
      throw new NonRetriableError(
        "Unclosed template tag '{{' in workflow expression",
      );
    }

    const rawExpr = template.slice(openIdx + 2, closeIdx).trim();
    if (!rawExpr) {
      throw new NonRetriableError(
        "Empty template expression '{{}}' in workflow template",
      );
    }

    const isJsonHelper = rawExpr.startsWith("json ");
    const pathExpr = isJsonHelper ? rawExpr.slice(5).trim() : rawExpr;
    if (
      !pathExpr ||
      /\s/.test(pathExpr.replace(/\[[^\]]*\]/g, "")) ||
      parsePathSegments(pathExpr) === null
    ) {
      throw new NonRetriableError(
        `Invalid template expression '{{${rawExpr}}}' in workflow template`,
      );
    }
    const resolved = resolvePath(context, pathExpr);
    output += formatInterpolatedValue(resolved, isJsonHelper);
    cursor = closeIdx + 2;
  }

  return output;
}
