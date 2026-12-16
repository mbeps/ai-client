/**
 * Ensures a tool payload is in normalised form: parses JSON strings, passes objects through.
 */
export function normaliseToolPayload(payload: unknown): unknown {
  if (typeof payload === "string") {
    try {
      return JSON.parse(payload);
    } catch {
      return payload;
    }
  }
  return payload;
}
