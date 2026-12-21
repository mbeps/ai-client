/**
 * Extracts inline payload data from various run properties across Inngest versions.
 *
 * @param run - Raw run record from Inngest
 * @returns The resolved payload data record if present
 * @author Maruf Bepary
 */
export function extractInlinePayloadData(
  run: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const trigger = run.trigger as { data?: unknown } | undefined;
  if (trigger?.data && typeof trigger.data === "object") {
    return trigger.data as Record<string, unknown>;
  }
  const event = run.event as { data?: unknown } | undefined;
  if (event?.data && typeof event.data === "object") {
    return event.data as Record<string, unknown>;
  }
  if (run.data && typeof run.data === "object") {
    return run.data as Record<string, unknown>;
  }
  return undefined;
}
