import { ERROR_CODE } from "@/lib/error/error-code";
import { inngest } from "@/lib/inngest/client";
import { HTTP_TIMEOUT_MS } from "@/lib/inngest/config/http-timeout-ms";
import { resolveInngestApiBaseUrl } from "@/lib/inngest/config/resolve-inngest-api-base-url";
import { resolveInngestHeaders } from "@/lib/inngest/config/resolve-inngest-headers";
import { resolveRunEventData } from "@/lib/inngest/run-service/resolve-run-event-data";
import { computeDurationMs } from "@/lib/inngest/run-service/run-metadata/compute-duration-ms";
import { extractErrorMessage } from "@/lib/inngest/run-service/run-metadata/extract-error-message";
import { isMismatchedUser } from "@/lib/inngest/run-service/run-metadata/is-mismatched-user";
import { normalizeRunFields } from "@/lib/inngest/run-service/run-metadata/normalize-run-fields";
import { resolveJobMetadata } from "@/lib/inngest/run-service/run-metadata/resolve-job-metadata";
import { resolveJobType } from "@/lib/inngest/run-service/run-metadata/resolve-job-type";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { JobItem, JobStatus } from "@/types/jobs";

const log = getLogger(["app", "inngest", "run-service"]);

const EVENT_DEREF_CONCURRENCY = 10;

/** Constructs the Inngest REST API URL for listing runs with query filters. */
function buildRunsUrl(
  baseUrl: string,
  userId: string,
  options?: {
    status?: JobStatus[];
    limit?: number;
    chatId?: string;
    anyUser?: boolean;
  },
): URL {
  const url = new URL(`${baseUrl}/v2/runs`);
  const query =
    options?.anyUser && options?.chatId
      ? `event.data.chatId == ${JSON.stringify(options.chatId)}`
      : options?.chatId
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
export async function fetchUserInngestRuns(
  userId: string,
  options?: {
    status?: JobStatus[];
    limit?: number;
    chatId?: string;
    anyUser?: boolean;
  },
) {
  try {
    log.debug("Fetching Inngest runs for app", {
      appId: inngest.id,
      userId,
    });

    const baseUrl = resolveInngestApiBaseUrl();
    const headers = resolveInngestHeaders();
    const url = buildRunsUrl(baseUrl, userId, options);
    const signal = AbortSignal.timeout(HTTP_TIMEOUT_MS);

    const res = await fetch(url.toString(), {
      headers,
      signal,
    });

    if (!res.ok) {
      return fail({
        code: ERROR_CODE.UPSTREAM_HTTP,
        message: `Job runner returned HTTP ${res.status}`,
        status: res.status,
      });
    }

    const body = await res.json();
    // The Inngest v2 dev API omits data entirely for a valid empty page.
    const data =
      body?.data === undefined &&
      typeof body?.metadata?.fetchedAt === "string" &&
      typeof body?.page?.limit === "number"
        ? []
        : body?.data;
    if (
      !Array.isArray(data) ||
      data.some(
        (run: unknown) => !run || typeof run !== "object" || Array.isArray(run),
      )
    ) {
      return fail({
        code: ERROR_CODE.UPSTREAM_HTTP,
        message: "Job runner returned an invalid response",
      });
    }
    const runs: Array<Record<string, unknown>> = data;
    const eventCache = new Map<
      string,
      Promise<{ data?: Record<string, unknown>; name?: string } | null>
    >();

    const tenantFilter =
      options?.anyUser && options?.chatId ? undefined : userId;
    const jobResults: Array<JobItem | null> = [];
    for (let i = 0; i < runs.length; i += EVENT_DEREF_CONCURRENCY) {
      const batch = runs.slice(i, i + EVENT_DEREF_CONCURRENCY);
      const batchResults = await Promise.all(
        batch.map((run) =>
          buildJobItem(
            run,
            baseUrl,
            tenantFilter ?? "",
            headers,
            signal,
            eventCache,
          ),
        ),
      );
      jobResults.push(...batchResults);
    }

    const jobs = jobResults.filter((job): job is JobItem => job !== null);
    return ok(jobs);
  } catch {
    log.warn("Inngest run service offline or unreachable for {userId}", {
      userId,
    });
    return fail({
      code: ERROR_CODE.UPSTREAM_HTTP,
      message: "Unable to reach the job runner",
    });
  }
}
