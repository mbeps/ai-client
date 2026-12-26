import { HTTP_TIMEOUT_MS } from "@/lib/inngest/config/http-timeout-ms";
import { resolveInngestApiBaseUrl } from "@/lib/inngest/config/resolve-inngest-api-base-url";
import { resolveInngestHeaders } from "@/lib/inngest/config/resolve-inngest-headers";
import { resolveRunEventData } from "@/lib/inngest/run-service/resolve-run-event-data";
import { isAlreadyEndedError } from "@/lib/inngest/run-service/run-metadata/is-already-ended-error";
import { isMismatchedUser } from "@/lib/inngest/run-service/run-metadata/is-mismatched-user";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "inngest", "run-service"]);

/** Verifies that the requested Inngest run belongs to the given user before cancellation. */
async function verifyRunOwnership(
  baseUrl: string,
  headers: Record<string, string>,
  runId: string,
  userId: string,
  signal: AbortSignal,
): Promise<{ ok: boolean; error?: string }> {
  const runRes = await fetch(`${baseUrl}/v2/runs/${runId}`, {
    headers,
    signal,
  });

  if (!runRes.ok) {
    return {
      ok: false,
      error: `Failed to verify run ownership: HTTP ${runRes.status}`,
    };
  }

  const runBody = await runRes.json();
  const run = runBody?.data ?? runBody;
  const { payloadData } = await resolveRunEventData(
    run,
    baseUrl,
    headers,
    signal,
  );

  if (isMismatchedUser(payloadData, userId)) {
    return {
      ok: false,
      error: "Run does not belong to user or trigger payload is missing",
    };
  }

  return { ok: true };
}

/**
 * Cancels an Inngest background workflow run.
 * When `userId` is provided, verifies ownership by fetching run details before cancelling.
 * Uses the Inngest REST v2 API (`POST /v2/runs/{runId}/cancel`) uniformly across environments.
 *
 * @param runId - Workflow run identifier
 * @param userId - Optional user identifier to verify ownership
 * @returns Success flag and optional error message
 * @author Maruf Bepary
 */
export async function cancelInngestRun(
  runId: string,
  userId?: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const baseUrl = resolveInngestApiBaseUrl();
    const headers = resolveInngestHeaders();
    const signal = AbortSignal.timeout(HTTP_TIMEOUT_MS);

    if (userId) {
      const ownership = await verifyRunOwnership(
        baseUrl,
        headers,
        runId,
        userId,
        signal,
      );
      if (!ownership.ok) {
        return {
          success: false,
          error: ownership.error,
        };
      }
    }

    const res = await fetch(`${baseUrl}/v2/runs/${runId}/cancel`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
      signal,
    });

    if (res.ok || res.status === 409) {
      return { success: true };
    }

    const errText = await res.text();
    if (isAlreadyEndedError(errText)) {
      return { success: true };
    }

    return {
      success: false,
      error: errText || `Failed with status ${res.status}`,
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    log.warn("Failed to cancel Inngest run: {error}", {
      error: errorMsg,
      runId,
      userId,
    });
    return {
      success: false,
      error: errorMsg,
    };
  }
}
