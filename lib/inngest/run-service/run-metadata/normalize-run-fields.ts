import { extractInlinePayloadData } from "@/lib/inngest/run-service/run-metadata/extract-inline-payload-data";
import { firstNonEmpty } from "@/lib/inngest/run-service/run-metadata/first-non-empty";
import type { NormalizedRun } from "@/types/inngest/normalized-run";
import type { JobStatus } from "@/types/jobs";

/**
 * Normalizes an Inngest run object into standard application fields.
 * Supports canonical v2 structures (`function.id`, `trigger.eventName`) as well as
 * legacy/flat properties (`function_id`, `event_name`).
 *
 * @param run - Raw run record
 * @param fallbackPayloadData - Optional externally resolved payload data (e.g. from /v1/events)
 * @param fallbackEventName - Optional externally resolved event name
 * @returns NormalizedRun
 * @author Maruf Bepary
 */
export function normalizeRunFields(
  run: Record<string, unknown>,
  fallbackPayloadData?: Record<string, unknown>,
  fallbackEventName?: string,
): NormalizedRun {
  const fn = run.function as
    | { slug?: string; id?: string; name?: string }
    | undefined;
  const trigger = run.trigger as
    | { eventName?: string; name?: string }
    | undefined;
  const r = run as Record<string, string | undefined>;
  const functionId =
    firstNonEmpty<string>(fn?.slug, fn?.id, r.function_id, r.functionId) ?? "";
  const functionName =
    firstNonEmpty<string>(
      fn?.name,
      r.function_name,
      r.functionName,
      functionId,
    ) ?? "";
  const eventName =
    firstNonEmpty<string>(
      trigger?.eventName,
      r.event_name,
      r.eventName,
      trigger?.name,
      fallbackEventName,
    ) ?? "";
  const queuedAt =
    firstNonEmpty<string>(r.queued_at, r.queuedAt) ?? new Date().toISOString();
  const startedAt = firstNonEmpty<string>(r.started_at, r.startedAt) ?? null;
  const endedAt = firstNonEmpty<string>(r.ended_at, r.endedAt) ?? null;

  return {
    payloadData: extractInlinePayloadData(run) ?? fallbackPayloadData,
    eventName,
    functionId,
    functionName,
    status: (run.status as JobStatus) || "QUEUED",
    queuedAt,
    startedAt,
    endedAt,
    output: firstNonEmpty(run.output, run.error),
  };
}
