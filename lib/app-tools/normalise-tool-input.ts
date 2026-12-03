/**
 * Attempts to parse a JSON string; returns the original value if not a string or invalid JSON.
 *
 * @param value - Candidate value to parse
 * @returns Parsed JSON value or original value
 * @author Maruf Bepary
 */
export function tryParseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/**
 * Recursively removes `null` properties from objects unless explicitly preserved by key.
 *
 * @param value - Value to clean
 * @param preserveNullKeys - Optional set of top-level keys where `null` is meaningful
 * @returns Cleaned value with non-nullable `null` fields stripped
 * @author Maruf Bepary
 */
export function stripNullOptionals(
  value: unknown,
  preserveNullKeys?: ReadonlySet<string>,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripNullOptionals(item));
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const cleaned: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null) {
      if (preserveNullKeys?.has(key)) {
        cleaned[key] = null;
      }
      continue;
    }
    cleaned[key] = stripNullOptionals(entry);
  }
  return cleaned;
}

/**
 * Normalises raw tool-call arguments before Zod validation.
 * Tolerates JSON-stringified payloads or array/object fields and strips explicit
 * `null` values on non-nullable optional fields so advertised JSON Schemas stay flat.
 *
 * @param val - Raw tool input
 * @param options - Optional JSON-stringified field names and preserved nullable keys
 * @returns Normalised input object
 * @author Maruf Bepary
 */
export function normaliseToolInput(
  val: unknown,
  options?: {
    jsonFields?: readonly string[];
    preserveNullKeys?: ReadonlySet<string>;
  },
): unknown {
  const target = tryParseJson(val);
  if (typeof target !== "object" || target === null || Array.isArray(target)) {
    return target;
  }
  const record: Record<string, unknown> = {
    ...(target as Record<string, unknown>),
  };
  if (options?.jsonFields) {
    for (const field of options.jsonFields) {
      if (typeof record[field] === "string") {
        record[field] = tryParseJson(record[field]);
      }
    }
  }
  return stripNullOptionals(record, options?.preserveNullKeys);
}
