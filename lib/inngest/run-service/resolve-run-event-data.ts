import { getLogger } from "@/lib/logger";
import { extractInlinePayloadData } from "@/lib/inngest/run-service/run-metadata/extract-inline-payload-data";
import { extractTriggerEventId } from "@/lib/inngest/run-service/run-metadata/extract-trigger-event-id";
import { JobItem, JobStatus } from "@/types/jobs";
import { normalizeRunFields } from "./run-metadata/normalize-run-fields";
import { isMismatchedUser } from "./run-metadata/is-mismatched-user";
import { resolveJobType } from "./run-metadata/resolve-job-type";
import { resolveJobMetadata } from "./run-metadata/resolve-job-metadata";
import { computeDurationMs } from "./run-metadata/compute-duration-ms";
import { extractErrorMessage } from "./run-metadata/extract-error-message";

const log = getLogger(["app", "inngest", "run-service"]);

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

/**
 * Constructs the Inngest v2 runs query URL with CEL expression filtering.
 *
 * @param baseUrl - Normalized Inngest API base URL
 * @param userId - Target user identifier
 * @param options - Optional status and limit filters
 * @returns Fully constructed URL
 * @author Maruf Bepary
 */
const EVENT_DEREF_CONCURRENCY = 10;

function buildRunsUrl(
  baseUrl: string,
  userId: string,
  options?: { status?: JobStatus[]; limit?: number; chatId?: string },
): URL {
  const url = new URL(`${baseUrl}/v2/runs`);
  const query = options?.chatId
    ? `event.data.userId == ${JSON.stringify(userId)} && event.data.chatId == ${JSON.stringify(options.chatId)}`
    : `event.data.userId == ${JSON.stringify(userId)}`;
  url.searchParams.set("query", query);
  url.searchParams.set("limit", String(options?.limit ?? 20));

  if (options?.status && options.status.length > 0) {
    for (const s of options.status) {
      url.searchParams.append("status", s);
    }
  }

  return url;
}

/**
 * Normalizes an Inngest run and constructs a JobItem, verifying user tenant boundaries.
 *
 * @param run - Raw run record from Inngest
 * @param baseUrl - Inngest API base URL
 * @param userId - Requesting user identifier
 * @param headers - Request headers
 * @param signal - AbortSignal
 * @param eventCache - In-flight event promise cache
 * @returns JobItem or null if mismatched/invalid
 * @author Maruf Bepary
 */
async function buildJobItem(
  run: Record<string, unknown>,
  baseUrl: string,
  userId: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  eventCache: Map<
    string,
    Promise<{ data?: Record<string, unknown>; name?: string } | null>
  >,
): Promise<JobItem | null> {
  const { payloadData, eventNameFallback } = await resolveRunEventData(
    run,
    baseUrl,
    headers,
    signal,
    eventCache,
  );

  const norm = normalizeRunFields(run, payloadData, eventNameFallback);

  if (isMismatchedUser(norm.payloadData, userId)) {
    return null;
  }

  const jobType = resolveJobType(norm.eventName);
  const metadata = resolveJobMetadata(
    jobType,
    norm.eventName,
    norm.functionName,
    norm.payloadData,
  );

  return {
    id: String(run.id ?? ""),
    functionId: norm.functionId,
    functionName: norm.functionName,
    eventName: norm.eventName,
    type: jobType,
    title: metadata.title,
    subtitle: metadata.subtitle,
    status: norm.status,
    queuedAt: norm.queuedAt,
    startedAt: norm.startedAt,
    endedAt: norm.endedAt,
    durationMs: computeDurationMs(norm.startedAt, norm.endedAt),
    url: metadata.url,
    errorMessage: extractErrorMessage(norm.status, norm.output),
    entityId: metadata.entityId,
  };
}

/**
 * Fetches Inngest background job runs for a user with automatic offline resilience.
 * Uses the Inngest REST v2 API (`GET /v2/runs`) uniformly across local development and production.
 *
 * @param userId - Authenticated user identifier
 * @param options - Optional status filter and pagination limit
 * @returns Result object containing job items, offline flag, and optional error message
 * @author Maruf Bepary
 */
