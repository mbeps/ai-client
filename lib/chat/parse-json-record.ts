/**
 * Type guard checking whether a value is a non-null, non-array object.
 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Safely parses a JSON string or passes through a plain object record,
 * returning `null` for invalid JSON, arrays, primitives, or `null`/`undefined`.
 *
 * @param raw - Unknown value or JSON string
 * @returns Plain record object or `null`
 * @author Maruf Bepary
 */
export function parseJsonRecord(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return isPlainRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return isPlainRecord(raw) ? raw : null;
}
