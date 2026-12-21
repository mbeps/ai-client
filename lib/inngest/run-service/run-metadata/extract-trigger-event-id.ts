/**
 * Extracts triggering event identifier from Inngest v2 or flat run records.
 *
 * @param run - Raw run record from Inngest
 * @returns Event ULID string or undefined
 * @author Maruf Bepary
 */
export function extractTriggerEventId(
  run: Record<string, unknown>,
): string | undefined {
  const trigger = run.trigger as { eventIds?: unknown } | undefined;
  if (Array.isArray(trigger?.eventIds) && trigger.eventIds.length > 0) {
    return String(trigger.eventIds[0]);
  }
  const eventId = run.event_id ?? run.eventId;
  return typeof eventId === "string" ? eventId : undefined;
}
