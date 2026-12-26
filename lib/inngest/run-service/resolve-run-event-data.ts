import { extractInlinePayloadData } from "@/lib/inngest/run-service/run-metadata/extract-inline-payload-data";
import { extractTriggerEventId } from "@/lib/inngest/run-service/run-metadata/extract-trigger-event-id";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "inngest", "run-service"]);

/** Fetches the raw event payload for a given Inngest event ID. */
async function fetchEventPayload(
  baseUrl: string,
  eventId: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  cache: Map<
    string,
    Promise<{ data?: Record<string, unknown>; name?: string } | null>
  >,
): Promise<{ data?: Record<string, unknown>; name?: string } | null> {
  const cached = cache.get(eventId);
  if (cached) return cached;

  const fetchPromise = (async () => {
    try {
      const res = await fetch(`${baseUrl}/v1/events/${eventId}`, {
        headers,
        signal,
      });
      if (!res.ok) return null;
      const body = await res.json();
      const eventData = body?.data;
      if (!eventData || typeof eventData !== "object") return null;
      return {
        data: eventData.data,
        name: eventData.name,
      };
    } catch (err) {
      log.debug("Failed to fetch event payload for event {eventId}: {error}", {
        eventId,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  })();

  cache.set(eventId, fetchPromise);
  return fetchPromise;
}

/**
 * Resolves run event payload data, either from inline run properties or via fallback fetch.
 *
 * @param run - Raw run record from Inngest
 * @param baseUrl - Inngest API base URL
 * @param headers - HTTP headers
 * @param signal - AbortSignal
 * @param eventCache - In-flight event promise cache
 * @returns Object containing resolved payload data and optional fallback event name
 * @author Maruf Bepary
 */
export async function resolveRunEventData(
  run: Record<string, unknown>,
  baseUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  eventCache: Map<
    string,
    Promise<{ data?: Record<string, unknown>; name?: string } | null>
  > = new Map(),
): Promise<{
  payloadData?: Record<string, unknown>;
  eventNameFallback?: string;
}> {
  let payloadData = extractInlinePayloadData(run);
  let eventNameFallback: string | undefined;

  if (!payloadData) {
    const eventId = extractTriggerEventId(run);
    if (eventId) {
      const eventResult = await fetchEventPayload(
        baseUrl,
        eventId,
        headers,
        signal,
        eventCache,
      );
      if (eventResult?.data) {
        payloadData = eventResult.data;
      }
      if (eventResult?.name) {
        eventNameFallback = eventResult.name;
      }
    }
  }

  return { payloadData, eventNameFallback };
}
